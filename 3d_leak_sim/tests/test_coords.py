from __future__ import annotations

import numpy as np

from leak_sim.array_geom import build_array
from leak_sim.constants import Y_ARRAY_M, Y_KICK_M
from leak_sim.constants import AEROSOL_OUT_DEFAULT_MM
from leak_sim.coords import (
    QUAT_ARRAY,
    QUAT_CAN_X90,
    R_ARRAY,
    R_ARRAY_DOC,
    R_CAN,
    array_facing_world,
    array_local_to_world_m,
    freecad_z_up_to_threejs_y_up,
    quat_xyzw_to_rotation,
    rod_origin_world_m,
    rotation_angle_deg,
    threejs_y_up_to_freecad_z_up,
)
from leak_sim.scene import scene_manifest


def test_can_rotation_matches_plus_90_about_x():
    r = quat_xyzw_to_rotation(*QUAT_CAN_X90)
    expected = np.array([[1.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]])
    assert np.allclose(r, expected, atol=1e-9)
    assert np.allclose(R_CAN, expected, atol=1e-9)


def test_array_rotation_and_facing():
    r = quat_xyzw_to_rotation(*QUAT_ARRAY)
    assert rotation_angle_deg(r, R_ARRAY_DOC) <= 0.1
    assert np.allclose(R_ARRAY, R_ARRAY_DOC, atol=1e-6)
    facing = array_facing_world()
    assert np.allclose(facing, [-1.0, 0.0, 0.0], atol=1e-6)


def test_array_local_to_world_formula():
    p = array_local_to_world_m(0.010, -0.020, 0.0)
    assert np.allclose(p, [0.335, 0.120, 0.100])


def test_rod_stroke_world_x():
    retracted = rod_origin_world_m(0.0)
    extended = rod_origin_world_m(1.0)
    assert abs(retracted[0] + 0.040) < 1e-6
    assert abs(extended[0] - 0.035) < 1e-6
    assert abs((extended[0] - retracted[0]) - 0.075) < 1e-4


def test_kick_distance_95mm():
    assert abs((Y_ARRAY_M - Y_KICK_M) - 0.095) < 1e-6


def test_cad_array_metrics():
    array = build_array()
    assert array.m == 64
    assert abs(array.d_min_m * 1000.0 - 13.287) < 0.01
    assert abs(array.f_alias_hz / 1000.0 - 12.91) < 0.05
    assert abs(array.rayleigh_m * 1000.0 - 23.6) < 0.3
    assert abs(array.aperture_m - 0.1486) < 0.001


def test_aerosol_out_default_and_tbd_flag():
    scene = scene_manifest()
    assert scene["aerosol_out_tbd"] is True
    out = scene["stations"]["Aerosol_out"]
    assert abs(out["x_m"] - 0.0) < 1e-12
    assert abs(out["y_m"] + 0.430) < 1e-12
    assert abs(out["z_m"] - 0.067) < 1e-12
    assert AEROSOL_OUT_DEFAULT_MM == (0.0, -430.0, 67.0)


def test_threejs_basis_change_roundtrip():
    p = np.array([0.335, 0.100, 0.090])
    q = freecad_z_up_to_threejs_y_up(p)
    assert np.allclose(q, [0.335, 0.090, -0.100])
    back = threejs_y_up_to_freecad_z_up(q)
    assert np.allclose(back, p)


def test_subset_and_spiral_layouts():
    subset = build_array(layout="subset", n_mics=16)
    spiral = build_array(layout="spiral", n_mics=32)
    assert subset.m == 16
    assert spiral.m == 32
    assert subset.d_min_m > 0
    assert spiral.f_alias_hz > 0
