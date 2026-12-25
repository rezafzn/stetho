"""Coordinate transforms: FreeCAD Z-up mm ↔ SI m ↔ Three.js Y-up m."""

from __future__ import annotations

import math
from typing import Iterable

import numpy as np

from leak_sim.constants import ARRAY_ORIGIN_M, CAN_AXIS_Z_M, CAN_RADIUS_M


def mm_to_m(value_mm: float | np.ndarray) -> float | np.ndarray:
    return value_mm / 1000.0


def m_to_mm(value_m: float | np.ndarray) -> float | np.ndarray:
    return value_m * 1000.0


def quat_xyzw_to_rotation(qx: float, qy: float, qz: float, qw: float) -> np.ndarray:
    """FreeCAD unit quaternion (x, y, z, w) to a 3×3 rotation matrix."""
    x, y, z, w = qx, qy, qz, qw
    return np.array(
        [
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
        ],
        dtype=np.float64,
    )


def rotation_angle_deg(r_a: np.ndarray, r_b: np.ndarray) -> float:
    rel = r_a.T @ r_b
    cos_theta = np.clip((np.trace(rel) - 1.0) * 0.5, -1.0, 1.0)
    return float(np.degrees(np.arccos(cos_theta)))


# Documented placement quaternions (x, y, z, w).
QUAT_IDENTITY = (0.0, 0.0, 0.0, 1.0)
QUAT_CAN_X90 = (0.7071067811865476, 0.0, 0.0, 0.7071067811865476)
QUAT_ARRAY = (-0.7071067811865475, 0.0, -0.7071067811865476, 0.0)
QUAT_PNEU_Z90 = (0.0, 0.0, 0.7071067811865476, 0.7071067811865476)

R_CAN = quat_xyzw_to_rotation(*QUAT_CAN_X90)
R_ARRAY = quat_xyzw_to_rotation(*QUAT_ARRAY)
R_PNEU = quat_xyzw_to_rotation(*QUAT_PNEU_Z90)

# SCENE_SPEC §4.2 documented array rotation.
R_ARRAY_DOC = np.array(
    [
        [0.0, 0.0, 1.0],
        [0.0, -1.0, 0.0],
        [1.0, 0.0, 0.0],
    ],
    dtype=np.float64,
)


def local_to_world(p_local: np.ndarray, rotation: np.ndarray, translation: np.ndarray) -> np.ndarray:
    return rotation @ p_local + translation


def array_local_to_world_m(u_m: float, v_m: float, w_m: float = 0.0) -> np.ndarray:
    """World position of a baffle-local point. Default acoustic plane is w = 0."""
    # X_W = 0.335 + w, Y_W = 0.100 - v, Z_W = 0.090 + u
    return np.array(
        [ARRAY_ORIGIN_M[0] + w_m, ARRAY_ORIGIN_M[1] - v_m, ARRAY_ORIGIN_M[2] + u_m],
        dtype=np.float64,
    )


def world_to_array_uv_m(p_world: np.ndarray) -> tuple[float, float]:
    """Map a world point to array (U, V). U = +Z_A = world Z - 90 mm; V = world -(Y-100 mm)."""
    u = float(p_world[2] - ARRAY_ORIGIN_M[2])
    v = float(ARRAY_ORIGIN_M[1] - p_world[1])
    return u, v


def array_facing_world() -> np.ndarray:
    """Baffle faces local −W, which is world (−1, 0, 0)."""
    minus_w_local = np.array([0.0, 0.0, -1.0])
    return R_ARRAY_DOC @ minus_w_local


def rod_origin_world_m(stroke_s: float) -> np.ndarray:
    """pneumatic_2 origin. stroke_s in [0, 1]; pnemOn_mm = −75 s."""
    s = float(np.clip(stroke_s, 0.0, 1.0))
    pnem_on_m = -0.075 * s
    # X_rod = −0.040 − pnemOn, Y = 0, Z = 0.040
    return np.array([-0.040 - pnem_on_m, 0.0, 0.040], dtype=np.float64)


def pnem_on_mm(stroke_s: float) -> float:
    return -75.0 * float(np.clip(stroke_s, 0.0, 1.0))


def can_pose_world_m(y_m: float, x_m: float = 0.0, z_m: float = CAN_AXIS_Z_M) -> np.ndarray:
    return np.array([x_m, y_m, z_m], dtype=np.float64)


def default_leak_world_m(y_can_m: float) -> np.ndarray:
    """Pinhole on the +X face of the can, mid-body, facing the array."""
    return leak_world_m(0.0, y_can_m, CAN_AXIS_Z_M, 0.0, CAN_AXIS_Z_M)


def leak_world_m(
    x_can_m: float,
    y_can_m: float,
    z_pinhole_m: float,
    angle_deg: float,
    z_fallback_m: float = CAN_AXIS_Z_M,
) -> np.ndarray:
    """World pinhole pose. Angle 0° faces +X (array); +angle rotates toward +Y."""
    ang = math.radians(float(angle_deg))
    z = float(z_pinhole_m if z_pinhole_m is not None else z_fallback_m)
    return np.array(
        [
            float(x_can_m) + CAN_RADIUS_M * math.cos(ang),
            float(y_can_m) + CAN_RADIUS_M * math.sin(ang),
            z,
        ],
        dtype=np.float64,
    )


def leak_normal_world(angle_deg: float) -> np.ndarray:
    ang = math.radians(float(angle_deg))
    return np.array([math.cos(ang), math.sin(ang), 0.0], dtype=np.float64)


def freecad_z_up_to_threejs_y_up(p_z_up: Iterable[float]) -> np.ndarray:
    """Explicit basis change. Physics stays Z-up; this is renderer-only.

    FreeCAD / simulation: +X right, +Y belt, +Z up.
    Three.js default: +X right, +Y up, +Z toward viewer.
    Mapping: (x, y, z)_Zup → (x, z, −y)_Yup.
    """
    x, y, z = (float(v) for v in p_z_up)
    return np.array([x, z, -y], dtype=np.float64)


def threejs_y_up_to_freecad_z_up(p_y_up: Iterable[float]) -> np.ndarray:
    x, y, z = (float(v) for v in p_y_up)
    return np.array([x, -z, y], dtype=np.float64)


def wrap_angle_rad(angle: float) -> float:
    return math.atan2(math.sin(angle), math.cos(angle))
