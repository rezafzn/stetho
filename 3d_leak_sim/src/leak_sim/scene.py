"""Static scene manifest for GET /api/scene."""

from __future__ import annotations

from leak_sim.array_geom import build_array
from leak_sim.config import SimConfig
from leak_sim.constants import (
    ARRAY_ORIGIN_M,
    CAN_AXIS_Z_M,
    Y_ARRAY_M,
    Y_KICK_M,
    Y_SPAWN_M,
)
from leak_sim.coords import (
    QUAT_ARRAY,
    QUAT_CAN_X90,
    QUAT_IDENTITY,
    QUAT_PNEU_Z90,
    array_facing_world,
    rod_origin_world_m,
)


def scene_manifest(cfg: SimConfig | None = None) -> dict:
    cfg = cfg or SimConfig()
    array = build_array(layout="cad", n_mics=64, f_hz=cfg.f_hz, c_sound_m_s=cfg.c_sound_m_s)
    y_out = cfg.aerosol_out_mm[1] / 1000.0
    mics = [
        {"id": i, "x_m": float(p[0]), "y_m": float(p[1]), "z_m": float(p[2])}
        for i, p in enumerate(array.positions_m)
    ]
    return {
        "units": "m",
        "frame": "freecad_z_up",
        "aerosol_out_tbd": cfg.aerosol_out_tbd,
        "stations": {
            "Aerosol_in": {"x_m": 0.0, "y_m": Y_SPAWN_M, "z_m": CAN_AXIS_Z_M},
            "array": {"x_m": 0.0, "y_m": Y_ARRAY_M, "z_m": CAN_AXIS_Z_M},
            "Aerosol_kicked": {"x_m": 0.0, "y_m": Y_KICK_M, "z_m": CAN_AXIS_Z_M},
            "Aerosol_out": {
                "x_m": cfg.aerosol_out_mm[0] / 1000.0,
                "y_m": y_out,
                "z_m": cfg.aerosol_out_mm[2] / 1000.0,
            },
        },
        "nodes": [
            {
                "name": "conveyor-belt",
                "translation_m": [0.0, 0.0, 0.0],
                "quaternion_xyzw": list(QUAT_IDENTITY),
            },
            {
                "name": "Aerosol_in",
                "translation_m": [0.0, Y_SPAWN_M, CAN_AXIS_Z_M],
                "quaternion_xyzw": list(QUAT_CAN_X90),
            },
            {
                "name": "Aerosol_kicked",
                "translation_m": [0.0, Y_KICK_M, CAN_AXIS_Z_M],
                "quaternion_xyzw": list(QUAT_CAN_X90),
            },
            {
                "name": "Aerosol_out",
                "translation_m": [
                    cfg.aerosol_out_mm[0] / 1000.0,
                    y_out,
                    cfg.aerosol_out_mm[2] / 1000.0,
                ],
                "quaternion_xyzw": list(QUAT_CAN_X90),
                "tbd": cfg.aerosol_out_tbd,
            },
            {
                "name": "mic-array",
                "translation_m": list(ARRAY_ORIGIN_M),
                "quaternion_xyzw": list(QUAT_ARRAY),
                "facing_world": array_facing_world().tolist(),
            },
            {
                "name": "pneumatic_Part",
                "translation_m": [-0.040, 0.0, 0.040],
                "quaternion_xyzw": list(QUAT_PNEU_Z90),
            },
            {
                "name": "pneumatic_2_retracted",
                "translation_m": rod_origin_world_m(0.0).tolist(),
                "quaternion_xyzw": list(QUAT_IDENTITY),
            },
            {
                "name": "pneumatic_2_extended",
                "translation_m": rod_origin_world_m(1.0).tolist(),
                "quaternion_xyzw": list(QUAT_IDENTITY),
            },
        ],
        "microphones": mics,
        "d_min_m": array.d_min_m,
        "aperture_m": array.aperture_m,
        "f_alias_hz": array.f_alias_hz,
        "d_kick_m": Y_ARRAY_M - Y_KICK_M,
    }
