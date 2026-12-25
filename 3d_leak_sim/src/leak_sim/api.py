"""FastAPI control plane, static two-tab shell, and 25 Hz WebSocket telemetry."""

from __future__ import annotations

import asyncio
import os
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from leak_sim import __version__
from leak_sim.assets import detect_asset_mode, web_root
from leak_sim.config import SimConfig
from leak_sim.constants import STREAM_HZ
from leak_sim.presets import get_preset, list_presets
from leak_sim.scene import scene_manifest
from leak_sim.simulation import Simulation


class CommandBody(BaseModel):
    cmd: str
    args: dict[str, Any] = Field(default_factory=dict)


class EngineHost:
    def __init__(self, cfg: SimConfig | None = None) -> None:
        self.sim = Simulation(cfg)
        self.sim.reset()
        self.lock = asyncio.Lock()
        self.clients: set[WebSocket] = set()
        self._log_seq = self.sim.control.log_seq
        self._task: asyncio.Task | None = None

    async def start_loop(self) -> None:
        if self._task is None:
            self._task = asyncio.create_task(self._run_loop())

    async def stop_loop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def _run_loop(self) -> None:
        dt = 1.0 / STREAM_HZ
        while True:
            async with self.lock:
                if self.sim.running and not self.sim.paused:
                    self.sim.step_publish()
                snapshot = self.sim.snapshot()
                logs = self.sim.drain_logs(self._log_seq)
                self._log_seq = self.sim.control.log_seq
            await self._broadcast(snapshot)
            for log in logs:
                await self._broadcast(log)
            await asyncio.sleep(dt)

    async def _broadcast(self, payload: dict) -> None:
        dead: list[WebSocket] = []
        for ws in list(self.clients):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.discard(ws)

    def apply_command(self, cmd: str, args: dict[str, Any]) -> dict[str, Any]:
        sim = self.sim
        if cmd == "run":
            sim.start()
        elif cmd == "pause":
            sim.pause()
        elif cmd == "reset":
            sim.reset()
        elif cmd == "clear_log":
            sim.clear_log()
        elif cmd == "step":
            sim.step_once()
        elif cmd == "inject_leak":
            sim.inject_leak(int(args["can_id"]), float(args.get("spl_db", sim.cfg.leak_spl_db)))
        elif cmd == "spawn_can":
            leak = bool(args.get("leak", False))
            spl = args.get("spl_db")
            sim.spawn_can(leak=leak, spl_db=None if spl is None else float(spl))
        elif cmd == "set_speed":
            sim.set_speed(float(args["v_belt_m_s"]))
        elif cmd == "set_threshold":
            sim.set_threshold(float(args["threshold_db"]))
        elif cmd == "set_auto_spawn":
            sim.apply_config({"continuous_spawn": bool(args.get("enabled", True))})
        else:
            raise ValueError(f"unknown cmd {cmd}")
        return {"ok": True, "cmd": cmd, "t_sim_s": sim.t_sim_s}


def create_app(cfg: SimConfig | None = None, host: EngineHost | None = None) -> FastAPI:
    engine = host or EngineHost(cfg)
    preset_id = os.environ.get("STETHO_PRESET", "").strip()
    if preset_id and host is None:
        try:
            engine.sim.apply_preset(preset_id)
        except (KeyError, ValueError, TypeError):
            pass

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        await engine.start_loop()
        yield
        await engine.stop_loop()

    app = FastAPI(title="Stetho leak sim", version=__version__, lifespan=lifespan)
    app.state.engine = engine
    frontend = web_root()

    @app.get("/api/health")
    def health() -> dict:
        return {
            "ok": True,
            "mode": "sim",
            "version": __version__,
            "stream_hz": STREAM_HZ,
            "assets": detect_asset_mode(),
            "frontend": frontend.is_dir(),
        }

    @app.get("/api/scene")
    def scene() -> dict:
        payload = scene_manifest(engine.sim.cfg)
        payload["assets"] = {"mode": detect_asset_mode()}
        return payload

    @app.get("/api/config")
    def get_config() -> dict:
        payload = engine.sim.cfg.to_dict()
        payload["active_preset"] = engine.sim.active_preset
        return payload

    @app.get("/api/presets")
    def presets() -> dict:
        return {
            "ok": True,
            "presets": list_presets(),
            "active_preset": engine.sim.active_preset,
        }

    @app.post("/api/preset/{preset_id}")
    async def apply_preset(preset_id: str) -> dict:
        async with engine.lock:
            try:
                get_preset(preset_id)
            except KeyError as exc:
                raise HTTPException(status_code=404, detail={"ok": False, "error": str(exc)}) from exc
            try:
                return engine.sim.apply_preset(preset_id)
            except (ValueError, TypeError) as exc:
                raise HTTPException(status_code=400, detail={"ok": False, "error": str(exc)}) from exc

    @app.post("/api/config")
    async def post_config(payload: dict[str, Any]) -> dict:
        async with engine.lock:
            try:
                engine.sim.apply_config(payload)
            except (ValueError, TypeError) as exc:
                raise HTTPException(status_code=400, detail={"ok": False, "error": str(exc)}) from exc
            return engine.sim.cfg.to_dict()

    @app.post("/api/command")
    async def post_command(body: CommandBody) -> dict:
        async with engine.lock:
            try:
                return engine.apply_command(body.cmd, body.args)
            except (ValueError, KeyError, TypeError) as exc:
                return JSONResponse(status_code=400, content={"ok": False, "error": str(exc)})

    @app.get("/api/snapshot")
    async def snapshot() -> dict:
        async with engine.lock:
            return engine.sim.snapshot()

    @app.get("/api/logs")
    async def logs() -> dict:
        async with engine.lock:
            return {
                "ok": True,
                "log_seq": engine.sim.control.log_seq,
                "log_generation": engine.sim.control.log_generation,
                "system_log": engine.sim.system_log(),
            }

    @app.websocket("/ws/state")
    async def ws_state(ws: WebSocket) -> None:
        await ws.accept()
        engine.clients.add(ws)
        try:
            async with engine.lock:
                await ws.send_json(engine.sim.snapshot())
            while True:
                msg = await ws.receive_json()
                async with engine.lock:
                    if msg.get("type") == "command":
                        try:
                            await ws.send_json(engine.apply_command(msg["cmd"], msg.get("args") or {}))
                        except (ValueError, KeyError, TypeError) as exc:
                            await ws.send_json({"ok": False, "error": str(exc)})
                    elif msg.get("type") == "crosshair":
                        engine.sim.set_crosshair(int(msg["u_index"]), int(msg["v_index"]))
                    await ws.send_json(engine.sim.snapshot())
        except WebSocketDisconnect:
            pass
        finally:
            engine.clients.discard(ws)

    index = frontend / "index.html"
    if index.is_file():

        @app.get("/")
        def root() -> FileResponse:
            return FileResponse(index)

        app.mount("/", StaticFiles(directory=str(frontend), html=True), name="frontend")
    else:

        @app.get("/")
        def root_fallback() -> PlainTextResponse:
            return PlainTextResponse(
                "Stetho engine is running, but the web shell is missing. "
                "Use /api/health, /api/snapshot, and /ws/state."
            )

    return app


app = create_app()
