from __future__ import annotations

from pathlib import Path

from leak_sim.verification import run_verification_sweep, write_verification_outputs


def test_verification_smoke_sweep_passes_and_exports(tmp_path: Path):
    results = run_verification_sweep(smoke=True, seed=20190422)
    assert results["smoke"] is True
    assert results["seed"] == 20190422
    loc = results["sections"]["localization"]
    assert loc["rows"]
    assert loc["max_error_mm"] is not None
    assert loc["max_error_mm"] <= 15.0
    det = results["sections"]["detection_margin"]
    assert det["nominal_margin_db"] is not None
    assert det["nominal_margin_db"] >= 6.0
    clf = results["sections"]["classification"]
    assert clf["nominal_frr"] == 0.0
    assert clf["nominal_fnr"] == 0.0
    lat = results["sections"]["latency_budget"]
    assert lat["max_safe_speed_m_s"] > 0.5
    assert lat["pretrigger_lead_ms"] > 0.0
    assert results["pass"] is True
    paths = write_verification_outputs(results, tmp_path)
    assert paths["json"].is_file()
    assert paths["report"].is_file()
    assert paths["localization_svg"].is_file()
    report = paths["report"].read_text(encoding="utf-8")
    assert "Localization error" in report
    assert "Detection margin" in report
    assert "latency budget" in report.lower()
    svg = paths["localization_svg"].read_text(encoding="utf-8")
    assert svg.startswith("<svg")
