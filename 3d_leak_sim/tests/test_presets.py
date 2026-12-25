from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from leak_sim.api import EngineHost, create_app
from leak_sim.config import SimConfig
from leak_sim.presets import PRESET_IDS, get_preset, list_presets, resolved_config
from leak_sim.simulation import Simulation


def test_four_stakeholder_presets_are_valid():
    assert PRESET_IDS == ("nominal", "high_noise", "subtle_leak", "high_speed")
    payload = list_presets()
    assert len(payload) == 4
    for item in payload:
        assert item["label"]
        assert item["description"]
        cfg = resolved_config(get_preset(item["id"]))
        assert cfg.algorithm in ("das", "dr", "clean")
        assert 0.10 <= cfg.v_belt_m_s <= 1.00
    assert resolved_config(get_preset("nominal")).v_belt_m_s == 0.50
    assert resolved_config(get_preset("nominal")).algorithm == "dr"
    assert resolved_config(get_preset("high_noise")).algorithm == "dr"
    assert resolved_config(get_preset("high_noise")).snr_db <= 8.0
    assert resolved_config(get_preset("subtle_leak")).leak_spl_db < 80.0
    assert resolved_config(get_preset("high_speed")).v_belt_m_s == 1.00
    assert resolved_config(get_preset("high_speed")).high_speed_policy == "allow_miss"


def test_unknown_preset_raises():
    with pytest.raises(KeyError):
        get_preset("not-a-preset")


def test_apply_preset_resets_logs_config_and_updates_engine():
    sim = Simulation(SimConfig(auto_grid_fallback=False, leak_probability=0.0))
    sim.reset()
    result = sim.apply_preset("subtle_leak")
    assert result["ok"] is True
    assert sim.active_preset == "subtle_leak"
    assert sim.cfg.leak_spl_db == 76.0
    assert sim.cfg.pinhole_z_m == 0.145
    assert sim.t_sim_s == 0.0
    messages = [e.message for e in sim.control.state.logs]
    assert any(m.startswith("CONFIG preset=subtle_leak") for m in messages)
    sim.apply_config({"snr_db": 18.0})
    assert sim.active_preset is None


def _client() -> TestClient:
    host = EngineHost(SimConfig(auto_grid_fallback=False, max_cans=2, leak_can_ids=(1,)))
    return TestClient(create_app(host=host))


def test_presets_api_list_and_apply():
    with _client() as client:
        listed = client.get("/api/presets").json()
        assert listed["ok"] is True
        ids = [p["id"] for p in listed["presets"]]
        assert ids == ["nominal", "high_noise", "subtle_leak", "high_speed"]
        applied = client.post("/api/preset/high_noise").json()
        assert applied["ok"] is True
        assert applied["active_preset"] == "high_noise"
        cfg = client.get("/api/config").json()
        assert cfg["algorithm"] == "dr"
        assert cfg["snr_db"] == 6.0
        assert cfg["active_preset"] == "high_noise"
        logs = client.get("/api/logs").json()["system_log"]
        assert any(entry["category"] == "CONFIG" and "preset=high_noise" in entry["message"] for entry in logs)
        missing = client.post("/api/preset/nope")
        assert missing.status_code == 404
        speed = client.post("/api/preset/high_speed").json()
        assert speed["config"]["v_belt_m_s"] == 1.0
        snap = client.get("/api/snapshot").json()
        assert snap["budget"]["budget_ok"] is False
        assert snap["preset"] == "high_speed"
