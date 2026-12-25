from __future__ import annotations

from leak_sim.coords import rod_origin_world_m
from leak_sim.kinematics import ACT_RETRACTED
from conftest import make_sim


def test_belt_travel_to_array_and_kick():
    sim = make_sim(max_cans=1, continuous_spawn=True, v_belt_m_s=0.50)
    sim.start()
    can = sim.kin.cans[0]
    sim.run_for(0.660)
    assert abs(sim.kin.cans[0].y_m - 0.100) < 0.001
    sim.run_for(0.190)
    assert abs(sim.kin.cans[0].y_m - 0.005) < 0.001
    assert can.can_id == 1


def test_actuator_stroke_timing_and_retract():
    sim = make_sim(max_cans=1)
    sim.start()
    sim.kin.command_fire(sim.t_sim_s, 1)
    # Valve delay: no motion yet.
    sim.run_for(0.010)
    assert sim.kin.actuator.stroke_s == 0.0
    sim.run_for(0.070)
    assert sim.kin.actuator.stroke_s > 0.9
    origin = rod_origin_world_m(sim.kin.actuator.stroke_s)
    assert origin[0] > 0.020
    sim.run_for(0.200)
    assert sim.kin.actuator.state == ACT_RETRACTED
    assert sim.kin.actuator.stroke_s == 0.0
