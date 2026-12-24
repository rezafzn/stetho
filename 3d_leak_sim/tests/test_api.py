from __future__ import annotations

from fastapi.testclient import TestClient

from leak_sim.api import EngineHost, create_app
from leak_sim.config import SimConfig
from leak_sim.telemetry import decode_map_b64


def _client() -> TestClient:
    host = EngineHost(SimConfig(auto_grid_fallback=False, max_cans=2, leak_can_ids=(1,)))
    app = create_app(host=host)
    return TestClient(app)


def test_health_and_scene_and_config():
    with _client() as client:
        health = client.get("/api/health").json()
        assert health["ok"] is True
        assert health["mode"] == "sim"
        assert health["stream_hz"] == 25
        scene = client.get("/api/scene").json()
        assert abs(scene["d_kick_m"] - 0.095) < 1e-9
        assert scene["aerosol_out_tbd"] is True
        assert len(scene["microphones"]) == 64
        cfg = client.get("/api/config").json()
        assert cfg["algorithm"] == "dr"
        patched = client.post("/api/config", json={"threshold_db": 72.0, "snr_db": 18.0}).json()
        assert patched["threshold_db"] == 72.0
        bad = client.post("/api/config", json={"not_a_key": 1})
        assert bad.status_code == 400


def test_commands_and_snapshot_contract():
    with _client() as client:
        run = client.post("/api/command", json={"cmd": "run", "args": {}}).json()
        assert run["ok"] is True
        snap = client.get("/api/snapshot").json()
        assert snap["type"] == "state"
        assert snap["acoustic"]["map_layout"] == "u_fastest"
        assert snap["acoustic"]["alias_flag"] is True
        grid = snap["acoustic"]["grid_n"]
        decoded = decode_map_b64(snap["acoustic"]["map_db"], (grid, grid))
        assert decoded.shape == (grid, grid)
        pause = client.post("/api/command", json={"cmd": "pause", "args": {}}).json()
        assert pause["ok"] is True
        reset = client.post("/api/command", json={"cmd": "reset", "args": {}}).json()
        assert reset["ok"] is True
        bad = client.post("/api/command", json={"cmd": "fly", "args": {}})
        assert bad.status_code == 400
        assert bad.json()["ok"] is False


def test_websocket_state_and_command():
    with _client() as client:
        with client.websocket_connect("/ws/state") as ws:
            first = ws.receive_json()
            assert first["type"] == "state"
            ws.send_json({"type": "command", "cmd": "run", "args": {}})
            reply = ws.receive_json()
            assert reply["ok"] is True
            state = ws.receive_json()
            assert state["type"] == "state"
            ws.send_json({"type": "crosshair", "u_index": 10, "v_index": 12})
            moved = ws.receive_json()
            assert moved["acoustic"]["crosshair"]["u_index"] == 10
