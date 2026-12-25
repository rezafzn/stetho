from __future__ import annotations

from fastapi.testclient import TestClient

from leak_sim.api import EngineHost, create_app
from leak_sim.assets import detect_asset_mode, web_root
from leak_sim.config import SimConfig
from leak_sim.launcher import parse_args, ui_url


def _client() -> TestClient:
    host = EngineHost(SimConfig(auto_grid_fallback=False, max_cans=3, leak_can_ids=(2,)))
    return TestClient(create_app(host=host))


def test_web_shell_and_static_assets():
    assert (web_root() / "index.html").is_file()
    with _client() as client:
        root = client.get("/")
        assert root.status_code == 200
        assert "text/html" in root.headers["content-type"]
        assert "Stetho" in root.text
        assert "Simulation" in root.text
        assert "Detection" in root.text
        assert "sel-preset" in root.text
        assert "Nominal Production Line" in root.text
        css = client.get("/css/app.css")
        assert css.status_code == 200
        js = client.get("/js/app.js")
        assert js.status_code == 200
        detect = client.get("/js/detection_tab.js")
        assert detect.status_code == 200
        adapter = client.get("/js/telemetry_adapter.js")
        assert adapter.status_code == 200
        three = client.get("/vendor/three.module.js")
        assert three.status_code == 200
        health = client.get("/api/health").json()
        assert health["ok"] is True
        assert health["frontend"] is True
        assert health["assets"] == detect_asset_mode()
        assert detect_asset_mode() in ("glb", "parametric")
        scene = client.get("/api/scene").json()
        assert scene["assets"]["mode"] == detect_asset_mode()


def test_frontend_commands_and_websocket_roundtrip():
    with _client() as client:
        spawn = client.post("/api/command", json={"cmd": "spawn_can", "args": {"leak": True}}).json()
        assert spawn["ok"] is True
        snap = client.get("/api/snapshot").json()
        assert any(c["leak_source"] for c in snap["cans"])
        step = client.post("/api/command", json={"cmd": "step", "args": {}}).json()
        assert step["ok"] is True
        auto = client.post("/api/command", json={"cmd": "set_auto_spawn", "args": {"enabled": False}}).json()
        assert auto["ok"] is True
        cfg = client.get("/api/config").json()
        assert cfg["continuous_spawn"] is False
        patched = client.post(
            "/api/config",
            json={"leak_probability": 0.25, "pinhole_z_m": 0.080, "pinhole_angle_deg": 15.0, "snr_db": 18.0},
        ).json()
        assert patched["leak_probability"] == 0.25
        assert patched["pinhole_angle_deg"] == 15.0
        with client.websocket_connect("/ws/state") as ws:
            first = ws.receive_json()
            assert first["type"] == "state"
            ws.send_json({"type": "command", "cmd": "run", "args": {}})
            reply = ws.receive_json()
            assert reply["ok"] is True
            state = ws.receive_json()
            assert state["type"] == "state"
            ws.send_json({"type": "command", "cmd": "pause", "args": {}})
            assert ws.receive_json()["ok"] is True


def test_launcher_cli_flags():
    desktop = parse_args([])
    assert desktop.browser is False
    assert desktop.host == "127.0.0.1"
    assert desktop.port == 8765
    browser = parse_args(["--browser", "--host", "127.0.0.1", "--port", "8765", "--no-open"])
    assert browser.browser is True
    assert browser.no_open is True
    headless = parse_args(["--headless", "--preset", "nominal"])
    assert headless.headless is True
    assert headless.preset == "nominal"
    assert ui_url("127.0.0.1", 8765) == "http://127.0.0.1:8765/"
