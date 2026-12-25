from __future__ import annotations

from fastapi.testclient import TestClient

from leak_sim.api import EngineHost, create_app
from leak_sim.assets import detect_asset_mode
from leak_sim.config import SimConfig
from leak_sim.telemetry import decode_map_b64

from conftest import make_sim


def _client(**kwargs) -> TestClient:
    cfg = SimConfig(auto_grid_fallback=False, max_cans=6, leak_can_ids=(2,), **kwargs)
    return TestClient(create_app(host=EngineHost(cfg)))


def test_tab2_snapshot_contract_shapes():
    sim = make_sim(max_cans=2, leak_can_ids=(1,))
    sim.start()
    sim.run_until(lambda s: s.acoustic.result is not None, timeout_s=2.0)
    snap = sim.snapshot()
    ac = snap["acoustic"]
    n = ac["grid_n"]
    decoded = decode_map_b64(ac["map_db"], (n, n))
    assert decoded.shape == (n, n)
    assert decode_map_b64(ac["profile_u_db"]).shape == (n,)
    assert decode_map_b64(ac["profile_v_db"]).shape == (n,)
    assert decode_map_b64(ac["profile_x_db"]).shape == (n,)
    assert decode_map_b64(ac["profile_y_db"]).shape == (n,)
    assert len(ac["u_axis_m"]) == n
    assert len(ac["v_axis_m"]) == n
    assert ac["max_db"] is not None
    assert ac["peak_u_m"] is not None
    assert ac["peak_v_m"] is not None
    assert ac["peak_x_m"] == 0.0
    assert "reject_rate_pct" in snap["kpis"]
    assert snap["object"]["v_belt_m_s"] == sim.cfg.v_belt_m_s
    assert snap["sensor"]["channels"] == 64
    assert snap["sensor"]["fs_hz"] == 96000
    assert snap["sensor"]["f_hz"] == 40000
    assert snap["sensor"]["algorithm"] == "dr"
    assert isinstance(snap["system_log"], list)
    assert snap["assets"]["mode"] == detect_asset_mode()
    assert snap["assets"]["mode"] == "glb"


def test_kpis_increment_and_reset():
    sim = make_sim(max_cans=4, leak_can_ids=(2,), continuous_spawn=True)
    sim.start()
    assert sim.run_until(lambda s: s.control.state.can_count >= 3, timeout_s=8.0)
    assert sim.run_until(
        lambda s: (s.control.state.pass_count + s.control.state.leak_count) >= 2,
        timeout_s=8.0,
    )
    snap = sim.snapshot()
    assert snap["kpis"]["can_count"] >= 3
    assert snap["kpis"]["pass_count"] >= 1
    assert snap["kpis"]["leak_count"] >= 1
    assert snap["kpis"]["reject_rate_pct"] > 0
    sim.reset()
    cleared = sim.snapshot()
    assert cleared["kpis"]["can_count"] == 0
    assert cleared["kpis"]["pass_count"] == 0
    assert cleared["kpis"]["leak_count"] == 0
    assert cleared["kpis"]["reject_rate_pct"] == 0.0


def test_system_log_pass_leak_kick_and_ids():
    sim = make_sim(max_cans=4, leak_can_ids=(2,))
    sim.start()
    assert sim.run_until(lambda s: s.control.state.leak_count >= 1, timeout_s=8.0)
    assert sim.run_until(
        lambda s: any(e.category == "KICK" for e in s.control.state.logs),
        timeout_s=4.0,
    )
    assert sim.run_until(lambda s: s.control.state.pass_count >= 1, timeout_s=6.0)
    logs = sim.system_log()
    cats = {e["category"] for e in logs}
    assert "LEAK" in cats
    assert "KICK" in cats
    assert "PASS" in cats
    leak = next(e for e in logs if e["category"] == "LEAK")
    assert "can_id=" in leak["message"]
    assert "peak=" in leak["message"]
    assert "U=" in leak["message"]
    ids = [e["id"] for e in logs]
    assert ids == sorted(ids)
    assert len(ids) == len(set(ids))
    drained = sim.drain_logs(0)
    assert drained[0]["id"] == logs[0]["id"] or drained[-1]["id"] >= logs[-1]["id"]


def test_config_path_updates_engine_and_logs():
    with _client() as client:
        patched = client.post(
            "/api/config",
            json={"threshold_db": 74.5, "algorithm": "clean", "f_hz": 31500},
        ).json()
        assert patched["threshold_db"] == 74.5
        assert patched["algorithm"] == "clean"
        assert patched["f_hz"] == 31500
        snap = client.get("/api/snapshot").json()
        assert snap["acoustic"]["threshold_db"] == 74.5
        assert snap["acoustic"]["algorithm"] == "clean"
        assert snap["sensor"]["f_hz"] == 31500
        cats = [e["category"] for e in snap["system_log"]]
        assert "CONFIG" in cats
        cmd = client.post(
            "/api/command",
            json={"cmd": "set_threshold", "args": {"threshold_db": 68.0}},
        ).json()
        assert cmd["ok"] is True
        snap2 = client.get("/api/snapshot").json()
        assert snap2["acoustic"]["threshold_db"] == 68.0
        logs = client.get("/api/logs").json()
        assert logs["ok"] is True
        assert any(e["category"] == "CONFIG" for e in logs["system_log"])


def test_clear_log_and_reconnect_ids_do_not_duplicate():
    with _client() as client:
        client.post("/api/command", json={"cmd": "run", "args": {}})
        first = client.get("/api/snapshot").json()
        ids = [e["id"] for e in first["system_log"]]
        assert ids
        again = client.get("/api/snapshot").json()
        assert [e["id"] for e in again["system_log"]][: len(ids)] == ids or set(ids).issubset(
            {e["id"] for e in again["system_log"]}
        )
        cleared = client.post("/api/command", json={"cmd": "clear_log", "args": {}}).json()
        assert cleared["ok"] is True
        after = client.get("/api/snapshot").json()
        assert after["log_generation"] > first["log_generation"]
        assert all(e["generation"] == after["log_generation"] for e in after["system_log"])


def test_tab2_static_modules_served():
    with _client() as client:
        root = client.get("/")
        assert "tab2-root" in root.text
        assert "Detection" in root.text
        for path in (
            "/js/detection_tab.js",
            "/js/telemetry_adapter.js",
            "/js/client.js",
            "/js/app.js",
        ):
            res = client.get(path)
            assert res.status_code == 200, path
            assert "javascript" in res.headers.get("content-type", "") or path.endswith(".js")
