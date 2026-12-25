"""Runtime configuration matching the planning-document defaults."""

from __future__ import annotations

from dataclasses import asdict, dataclass, fields, replace
from typing import Any

from leak_sim.constants import (
    AEROSOL_OUT_DEFAULT_MM,
    ALPHA_DB_PER_M,
    C_SOUND_M_S,
    F0_HZ,
    FS_HZ,
    N_FRAME,
    SEED_DEFAULT,
    T_BF_S,
    T_DECIDE_S,
    T_HOLD_S,
    T_MARGIN_S,
    T_RETRACT_S,
    T_STROKE_S,
    T_VALVE_S,
)


ALLOWED_ALGORITHMS = ("das", "dr", "clean")
ALLOWED_POLICIES = ("slow_belt", "predictive_fire", "allow_miss")
ALLOWED_LAYOUTS = ("cad", "subset", "spiral")
ALLOWED_GRIDS = (41, 65)


@dataclass
class SimConfig:
    v_belt_m_s: float = 0.50
    can_pitch_m: float = 0.200
    leak_spl_db: float = 86.0
    snr_db: float = 20.0
    background_enabled: bool = True
    background_below_leak_db: float = 20.0
    threshold_db: float = 70.0
    hysteresis_db: float = 0.0
    min_margin_db: float = 6.0
    n_confirm: int = 2
    algorithm: str = "dr"
    grid_n: int = 65
    seed: int = SEED_DEFAULT
    high_speed_policy: str = "slow_belt"
    n_mics: int = 64
    array_layout: str = "cad"
    spiral_aperture_m: float = 0.1486
    alpha_db_per_m: float = ALPHA_DB_PER_M
    c_sound_m_s: float = C_SOUND_M_S
    f_hz: float = F0_HZ
    fs_hz: float = FS_HZ
    n_frame: int = N_FRAME
    snapshots_k: int = 1
    directivity_n: float = 0.0
    directivity_g_min: float = 0.15
    aerosol_out_mm: tuple[float, float, float] = AEROSOL_OUT_DEFAULT_MM
    aerosol_out_tbd: bool = True
    t_valve_s: float = T_VALVE_S
    t_stroke_s: float = T_STROKE_S
    t_hold_s: float = T_HOLD_S
    t_retract_s: float = T_RETRACT_S
    t_bf_s: float = T_BF_S
    t_decide_s: float = T_DECIDE_S
    t_margin_s: float = T_MARGIN_S
    clean_gain: float = 0.25
    clean_iterations: int = 25
    gate_y_m: float = 0.025
    gate_z_m: float = 0.040
    kick_gate_y_m: float = 0.012
    contact_stroke: float = 0.85
    max_cans: int | None = None
    continuous_spawn: bool = True
    leak_can_ids: tuple[int, ...] = ()
    leak_probability: float = 0.0
    pinhole_z_m: float = 0.067
    pinhole_angle_deg: float = 0.0
    auto_grid_fallback: bool = True

    def copy(self) -> "SimConfig":
        return replace(self)

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["aerosol_out_mm"] = list(self.aerosol_out_mm)
        data["leak_can_ids"] = list(self.leak_can_ids)
        return data

    def patch(self, updates: dict[str, Any]) -> "SimConfig":
        known = {f.name for f in fields(self)}
        unknown = set(updates) - known
        if unknown:
            raise ValueError(f"unknown config keys: {sorted(unknown)}")
        data = self.to_dict()
        data.update(updates)
        return config_from_dict(data)

    @property
    def t_frame_s(self) -> float:
        return self.n_frame / self.fs_hz

    @property
    def t_stroke_contact_s(self) -> float:
        return 0.85 * self.t_stroke_s

    @property
    def t_act_s(self) -> float:
        return self.t_valve_s + self.t_stroke_contact_s

    @property
    def t_sense_s(self) -> float:
        return self.t_frame_s + self.t_bf_s + self.t_decide_s

    @property
    def t_need_s(self) -> float:
        return self.t_sense_s + self.t_act_s + self.t_margin_s

    @property
    def y_exit_m(self) -> float:
        return self.aerosol_out_mm[1] / 1000.0


def config_from_dict(data: dict[str, Any]) -> SimConfig:
    payload = dict(data)
    if "aerosol_out_mm" in payload:
        xyz = tuple(float(v) for v in payload["aerosol_out_mm"])
        if len(xyz) != 3:
            raise ValueError("aerosol_out_mm must be (x, y, z) millimetres")
        payload["aerosol_out_mm"] = xyz
    if "leak_can_ids" in payload:
        payload["leak_can_ids"] = tuple(int(v) for v in payload["leak_can_ids"])
    cfg = SimConfig(**payload)
    validate_config(cfg)
    return cfg


def validate_config(cfg: SimConfig) -> None:
    if not (0.10 <= cfg.v_belt_m_s <= 1.00):
        raise ValueError("v_belt_m_s must be in [0.10, 1.00]")
    if cfg.algorithm not in ALLOWED_ALGORITHMS:
        raise ValueError(f"algorithm must be one of {ALLOWED_ALGORITHMS}")
    if cfg.high_speed_policy not in ALLOWED_POLICIES:
        raise ValueError(f"high_speed_policy must be one of {ALLOWED_POLICIES}")
    if cfg.array_layout not in ALLOWED_LAYOUTS:
        raise ValueError(f"array_layout must be one of {ALLOWED_LAYOUTS}")
    if cfg.grid_n not in ALLOWED_GRIDS:
        raise ValueError(f"grid_n must be one of {ALLOWED_GRIDS}")
    if cfg.n_mics < 8 or cfg.n_mics > 64:
        raise ValueError("n_mics must be in [8, 64]")
    if cfg.n_confirm < 1:
        raise ValueError("n_confirm must be >= 1")
    if cfg.snapshots_k < 1:
        raise ValueError("snapshots_k must be >= 1")
    if cfg.hysteresis_db < 0:
        raise ValueError("hysteresis_db must be >= 0")
    if not (0.0 <= cfg.leak_probability <= 1.0):
        raise ValueError("leak_probability must be in [0, 1]")
    if not (0.010 <= cfg.pinhole_z_m <= 0.160):
        raise ValueError("pinhole_z_m must be in [0.010, 0.160]")
    if not (-180.0 <= cfg.pinhole_angle_deg <= 180.0):
        raise ValueError("pinhole_angle_deg must be in [-180, 180]")
    nyquist = 0.5 * float(cfg.fs_hz)
    if not (10_000.0 <= cfg.f_hz <= min(80_000.0, nyquist - 1.0)):
        raise ValueError(f"f_hz must be in [10000, {min(80_000.0, nyquist - 1.0):.0f}]")
    if cfg.fs_hz <= 0:
        raise ValueError("fs_hz must be > 0")
