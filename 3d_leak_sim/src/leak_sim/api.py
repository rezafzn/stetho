"""FastAPI control plane and 25 Hz WebSocket telemetry."""

from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field

from leak_sim import __version__
from leak_sim.config import SimConfig
from leak_sim.constants import STREAM_HZ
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
        self._log_cursor = 0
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
                logs = self.sim.drain_logs(self._log_cursor)
                self._log_cursor = len(self.sim.control.state.logs)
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
            self._log_cursor = 0
        elif cmd == "inject_leak":
            sim.inject_leak(int(args["can_id"]), float(args.get("spl_db", sim.cfg.leak_spl_db)))
        elif cmd == "set_speed":
            sim.set_speed(float(args["v_belt_m_s"]))
        elif cmd == "set_threshold":
            sim.set_threshold(float(args["threshold_db"]))
        else:
            raise ValueError(f"unknown cmd {cmd}")
        return {"ok": True, "cmd": cmd, "t_sim_s": sim.t_sim_s}


def create_app(cfg: SimConfig | None = None, host: EngineHost | None = None) -> FastAPI:
    engine = host or EngineHost(cfg)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        await engine.start_loop()
        yield
        await engine.stop_loop()

    app = FastAPI(title="Stetho leak sim", version=__version__, lifespan=lifespan)
    app.state.engine = engine

    @app.get("/")
    def root() -> PlainTextResponse:
        return PlainTextResponse(
            "Stetho Phase 1 engine. UI tabs are scheduled for later phases. "
            "Use /api/health, /api/snapshot, and /ws/state."
        )

    @app.get("/api/health")
    def health() -> dict:
        return {"ok": True, "mode": "sim", "version": __version__, "stream_hz": STREAM_HZ}

    @app.get("/api/scene")
    def scene() -> dict:
        return scene_manifest(engine.sim.cfg)

    @app.get("/api/config")
    def get_config() -> dict:
        return engine.sim.cfg.to_dict()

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

    return app


app = create_app()
