from __future__ import annotations

import numpy as np

from leak_sim.acoustics import LeakSource, propagate_to_mics, received_spl_db, spl_at_range
from leak_sim.array_geom import alias_flag, build_array
from leak_sim.constants import C_SOUND_M_S, F0_HZ


def test_inverse_square_without_attenuation():
    mic = np.array([[0.0, 0.0, 0.0]])
    near = LeakSource(np.array([0.10, 0.0, 0.0]), 86.0, np.array([1.0, 0.0, 0.0]))
    far = LeakSource(np.array([0.335, 0.0, 0.0]), 86.0, np.array([1.0, 0.0, 0.0]))
    p_near = propagate_to_mics(near, mic, F0_HZ, C_SOUND_M_S, 0.0)[0]
    p_far = propagate_to_mics(far, mic, F0_HZ, C_SOUND_M_S, 0.0)[0]
    delta = float(received_spl_db(p_near) - received_spl_db(p_far))
    expected = 20.0 * np.log10(0.335 / 0.10)
    assert abs(delta - expected) < 0.2
    assert abs(float(received_spl_db(p_near)) - 86.0) < 0.2
    assert abs(spl_at_range(86.0, 0.335, 0.10, 0.0) - float(received_spl_db(p_far))) < 0.2


def test_atmospheric_attenuation_increment():
    mic = np.array([[0.0, 0.0, 0.0]])
    src = LeakSource(np.array([0.335, 0.0, 0.0]), 86.0, np.array([1.0, 0.0, 0.0]))
    p0 = propagate_to_mics(src, mic, F0_HZ, C_SOUND_M_S, 0.0)[0]
    p1 = propagate_to_mics(src, mic, F0_HZ, C_SOUND_M_S, 1.3)[0]
    extra = float(received_spl_db(p0) - received_spl_db(p1))
    expected = 1.3 * (0.335 - 0.10)
    assert abs(extra - expected) < 0.05
    assert abs(float(received_spl_db(p1)) - spl_at_range(86.0, 0.335, 0.10, 1.3)) < 0.2


def test_alias_telemetry():
    array = build_array()
    assert abs(array.d_min_m * 1000.0 - 13.287) < 0.01
    assert abs(array.f_alias_hz / 1000.0 - 12.91) < 0.05
    assert alias_flag(40_000.0, array.f_alias_hz) is True


def test_directivity_reduces_off_axis_level():
    mic = np.array([[0.0, 0.10, 0.0]])
    src = LeakSource(
        np.array([0.0, 0.0, 0.0]),
        86.0,
        np.array([1.0, 0.0, 0.0]),
        directivity_n=2.0,
        directivity_g_min=0.15,
    )
    p = propagate_to_mics(src, mic, F0_HZ, C_SOUND_M_S, 0.0)[0]
    src_omni = LeakSource(np.array([0.0, 0.0, 0.0]), 86.0, np.array([1.0, 0.0, 0.0]))
    p_omni = propagate_to_mics(src_omni, mic, F0_HZ, C_SOUND_M_S, 0.0)[0]
    assert abs(p) < abs(p_omni)
