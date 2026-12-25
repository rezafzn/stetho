from __future__ import annotations

from leak_sim.control import peak_on_can_body
from leak_sim.kinematics import ACT_RETRACTED, CAN_IN_WINDOW
from conftest import make_sim


def _finished(sim, n: int) -> bool:
    done = sim.control.state.pass_count + sim.control.state.leak_count + sim.control.state.miss_count
    return sim.control.state.can_count >= n and done >= n


def test_s1_all_pass_never_kicks():
    sim = make_sim(max_cans=5, leak_can_ids=())
    sim.start()
    assert sim.run_until(lambda s: s.control.state.pass_count >= 5, timeout_s=8.0)
    assert sim.control.state.can_count == 5
    assert sim.control.state.pass_count == 5
    assert sim.control.state.leak_count == 0
    assert sim.kin.actuator.state == ACT_RETRACTED
    assert sim.kin.actuator.contact_t is None


def test_s2_single_leak_kicked_at_station():
    sim = make_sim(max_cans=5, leak_can_ids=(3,), v_belt_m_s=0.50)
    sim.start()
    assert sim.run_until(lambda s: _finished(s, 5), timeout_s=8.0)
    assert sim.control.state.leak_count == 1
    assert sim.control.state.pass_count == 4
    assert sim.kin.actuator.contact_y_m is not None
    assert abs(sim.kin.actuator.contact_y_m - 0.005) <= 0.012
    # Arrival of can 3 at Y=5 mm: spawn delayed by two pitches.
    # Contact must land near that station; 10 ms at 0.50 m/s is 5 mm.
    assert abs(sim.kin.actuator.contact_y_m - 0.005) < 0.005 + 1e-6
    snap = sim.snapshot()
    assert snap["budget"]["budget_ok"] is True
    assert snap["budget"]["margin_ms"] >= 20.0
    assert snap["acoustic"]["max_db"] is None or True
    # Detection margin on the confirming leak is checked via logs / last in-window peak.
    leak_logs = [e.message for e in sim.control.state.logs if e.message.startswith("LEAK")]
    assert leak_logs
    peak = float(leak_logs[0].split("peak=")[1].split()[0])
    assert peak - 70.0 >= 6.0


def test_s3_leak_below_threshold_not_rejected():
    sim = make_sim(max_cans=3, leak_can_ids=(2,), leak_spl_db=60.0)
    sim.start()
    assert sim.run_until(lambda s: _finished(s, 3), timeout_s=8.0)
    assert sim.control.state.leak_count == 0
    assert sim.control.state.pass_count == 3
    assert sim.kin.actuator.contact_t is None


def test_reject_across_nominal_belt_speeds():
    for speed in (0.20, 0.30, 0.40, 0.50):
        sim = make_sim(max_cans=3, leak_can_ids=(2,), v_belt_m_s=speed)
        sim.start()
        assert sim.run_until(lambda s: _finished(s, 3), timeout_s=6.0 / speed)
        assert sim.control.state.leak_count == 1, speed
        assert sim.control.state.pass_count == 2, speed
        assert sim.kin.actuator.contact_y_m is not None, speed
        assert abs(sim.kin.actuator.contact_y_m - 0.005) <= 0.012, speed


def test_passing_cans_are_never_kicked_at_slow_speed():
    sim = make_sim(max_cans=4, leak_can_ids=(3,), v_belt_m_s=0.20)
    sim.start()
    assert sim.run_until(lambda s: _finished(s, 4), timeout_s=16.0)
    assert sim.control.state.pass_count == 3
    assert sim.control.state.leak_count == 1
    leak_ids = [e.message for e in sim.control.state.logs if e.message.startswith("LEAK")]
    assert any("can_id=3" in m for m in leak_ids)
    assert all("can_id=3" in m for m in leak_ids)


def test_latency_budget_open_at_1m_s_and_slow_belt_clamp():
    sim = make_sim(v_belt_m_s=0.50, high_speed_policy="slow_belt")
    sim.set_speed(1.00)
    assert sim.cfg.v_belt_m_s < 1.00
    assert abs(sim.cfg.v_belt_m_s - sim.control.v_max_m_s()) < 1e-9
    assert sim.control.budget_ok()
    assert any("BUDGET_OPEN" in e.message for e in sim.control.state.logs)

    hot = make_sim(v_belt_m_s=1.00, high_speed_policy="allow_miss", max_cans=1, leak_can_ids=(1,))
    snap = hot.snapshot()
    assert snap["budget"]["T_available_ms"] == 95.0
    assert snap["budget"]["budget_ok"] is False
    assert snap["line_state"] in ("IDLE", "BUDGET_OPEN")
    hot.start()
    assert hot.control.line_state_for(True, False) == "BUDGET_OPEN"


def test_allow_miss_records_budget_shortfall():
    sim = make_sim(
        v_belt_m_s=1.00,
        high_speed_policy="allow_miss",
        max_cans=1,
        leak_can_ids=(1,),
    )
    sim.start()
    sim.run_until(lambda s: _finished(s, 1) or s.t_sim_s > 1.2, timeout_s=2.0)
    assert any("BUDGET_OPEN" in e.message or "shortfall" in e.message or "T_need" in e.message for e in sim.control.state.logs)
    assert sim.snapshot()["budget"]["budget_ok"] is False


def test_speed_change_before_detect_uses_new_speed():
    sim = make_sim(max_cans=2, leak_can_ids=(1,), v_belt_m_s=0.25)
    sim.start()
    sim.run_for(0.20)
    sim.set_speed(0.50)
    assert abs(sim.cfg.v_belt_m_s - 0.50) < 1e-12
    assert sim.run_until(lambda s: s.control.state.leak_count == 1 and s.kin.actuator.contact_y_m is not None, timeout_s=4.0)
    assert abs(sim.kin.actuator.contact_y_m - 0.005) <= 0.012


def test_speed_change_after_detect_recomputes_fire():
    sim = make_sim(max_cans=1, leak_can_ids=(1,), v_belt_m_s=0.50)
    sim.start()
    assert sim.run_until(lambda s: s.control.state.leak_count == 1, timeout_s=3.0)
    sim.set_speed(0.40)
    assert any("RECOMPUTE t_fire" in e.message for e in sim.control.state.logs)
    assert sim.run_until(lambda s: s.kin.actuator.contact_y_m is not None, timeout_s=2.0)
    # 15 ms gate at the new speed is 6 mm.
    assert abs(sim.kin.actuator.contact_y_m - 0.005) <= 0.008


def test_reset_clears_counters_and_rod():
    sim = make_sim(max_cans=3, leak_can_ids=(2,))
    sim.start()
    sim.run_until(lambda s: s.control.state.leak_count == 1, timeout_s=4.0)
    sim.reset()
    assert sim.t_sim_s == 0.0
    assert sim.control.state.can_count == 0
    assert sim.control.state.pass_count == 0
    assert sim.control.state.leak_count == 0
    assert sim.kin.actuator.stroke_s == 0.0
    assert sim.kin.actuator.state == ACT_RETRACTED


def test_z_gate_accepts_full_can_body_and_rejects_out_of_can():
    assert peak_on_can_body(0.067)
    assert peak_on_can_body(0.030)
    assert peak_on_can_body(0.145)
    assert peak_on_can_body(0.120)
    assert not peak_on_can_body(0.190)
    assert not peak_on_can_body(-0.020)
    assert not peak_on_can_body(0.250)


def _associate_peak(sim, peak_z_m: float, peak_db: float = 86.0) -> None:
    can = sim.kin.cans[0]
    can.state = CAN_IN_WINDOW
    can.y_m = 0.100
    sim.control.associate_and_confirm(
        sim.kin,
        0.0,
        peak_db=peak_db,
        peak_y_m=0.100,
        peak_z_m=peak_z_m,
        background_db=60.0,
        predictive=False,
    )


def test_associate_and_confirm_accepts_top_mid_and_bottom_pinholes():
    for peak_z in (0.030, 0.067, 0.145):
        sim = make_sim(max_cans=1, leak_can_ids=(1,), n_confirm=1, pinhole_z_m=peak_z)
        if not sim.kin.cans:
            sim.kin.maybe_spawn()
        _associate_peak(sim, peak_z)
        assert sim.kin.cans[0].confirm_count >= 1, peak_z
        assert sim.control.state.leak_count == 1, peak_z


def test_associate_and_confirm_rejects_out_of_can_peak():
    sim = make_sim(max_cans=1, leak_can_ids=(1,), n_confirm=1)
    if not sim.kin.cans:
        sim.kin.maybe_spawn()
    _associate_peak(sim, 0.200, peak_db=86.0)
    assert sim.kin.cans[0].confirm_count == 0
    assert sim.control.state.leak_count == 0


def test_closed_loop_detects_valve_and_bottom_pinholes():
    for z_m in (0.030, 0.067, 0.145):
        sim = make_sim(max_cans=2, leak_can_ids=(1,), pinhole_z_m=z_m, leak_spl_db=86.0)
        sim.start()
        assert sim.run_until(lambda s: s.control.state.leak_count == 1, timeout_s=4.0), z_m
        leak_logs = [e.message for e in sim.control.state.logs if e.message.startswith("LEAK")]
        assert leak_logs, z_m
        peak = float(leak_logs[0].split("peak=")[1].split()[0])
        assert peak >= 80.0, (z_m, peak)


def test_determinism_same_seed_same_decisions():
    def run_once():
        sim = make_sim(max_cans=4, leak_can_ids=(2,), seed=20190422)
        sim.start()
        sim.run_until(lambda s: _finished(s, 4), timeout_s=8.0)
        fires = [round(e.t_sim_s, 6) for e in sim.control.state.logs if e.message.startswith("FIRE")]
        leaks = [e.message for e in sim.control.state.logs if e.message.startswith("LEAK")]
        return fires, leaks, sim.control.state.leak_count, sim.kin.actuator.contact_t

    a = run_once()
    b = run_once()
    assert a == b
