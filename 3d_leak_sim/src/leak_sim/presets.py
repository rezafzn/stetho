"""Stakeholder concept-demo presets for the Stetho line."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from leak_sim.config import SimConfig, config_from_dict, validate_config
from leak_sim.constants import SEED_DEFAULT


PRESET_CONFIG_KEYS = (
    "v_belt_m_s",
    "can_pitch_m",
    "leak_spl_db",
    "snr_db",
    "background_enabled",
    "background_below_leak_db",
    "threshold_db",
    "min_margin_db",
    "n_confirm",
    "algorithm",
    "grid_n",
    "seed",
    "high_speed_policy",
    "leak_probability",
    "pinhole_z_m",
    "pinhole_angle_deg",
    "continuous_spawn",
)


@dataclass(frozen=True)
class DemoPreset:
    id: str
    label: str
    description: str
    config: dict[str, Any]

    def to_dict(self) -> dict[str, Any]:
        cfg = resolved_config(self)
        return {
            "id": self.id,
            "label": self.label,
            "description": self.description,
            "config": {key: cfg.to_dict()[key] for key in PRESET_CONFIG_KEYS},
        }


def _base_config(**overrides: Any) -> dict[str, Any]:
    data = SimConfig().to_dict()
    payload = {key: data[key] for key in PRESET_CONFIG_KEYS}
    payload.update(overrides)
    payload.setdefault("seed", SEED_DEFAULT)
    payload.setdefault("continuous_spawn", True)
    payload.setdefault("grid_n", 65)
    payload.setdefault("threshold_db", 70.0)
    payload.setdefault("min_margin_db", 6.0)
    payload.setdefault("n_confirm", 2)
    payload.setdefault("background_enabled", True)
    payload.setdefault("can_pitch_m", 0.200)
    payload.setdefault("pinhole_angle_deg", 0.0)
    return payload


PRESETS: tuple[DemoPreset, ...] = (
    DemoPreset(
        id="nominal",
        label="Nominal Production Line",
        description=(
            "Default factory demo: 0.50 m/s belt, 86 dB pinhole leak, SNR 20 dB, "
            "realistic ambient floor, DAS+DR. Latency budget closes with margin."
        ),
        config=_base_config(
            v_belt_m_s=0.50,
            leak_spl_db=86.0,
            snr_db=20.0,
            background_below_leak_db=20.0,
            algorithm="dr",
            high_speed_policy="slow_belt",
            leak_probability=0.25,
            pinhole_z_m=0.067,
        ),
    ),
    DemoPreset(
        id="high_noise",
        label="High-Noise Factory Floor",
        description=(
            "Elevated ultrasonic ambient floor and SNR 6 dB. DAS+DR removes "
            "uncorrelated sensor noise so the leak peak stays above threshold; "
            "CLEAN remains available from the algorithm control."
        ),
        config=_base_config(
            v_belt_m_s=0.50,
            leak_spl_db=86.0,
            snr_db=6.0,
            background_below_leak_db=6.0,
            algorithm="dr",
            high_speed_policy="slow_belt",
            leak_probability=0.25,
            pinhole_z_m=0.067,
        ),
    ),
    DemoPreset(
        id="subtle_leak",
        label="Subtle Micro-Leak",
        description=(
            "Low-SPL 76 dB pinhole on the valve rim. Tests detection margin "
            "against the 70 dB threshold and millimetre-scale localization."
        ),
        config=_base_config(
            v_belt_m_s=0.50,
            leak_spl_db=76.0,
            snr_db=20.0,
            background_below_leak_db=20.0,
            algorithm="dr",
            high_speed_policy="slow_belt",
            leak_probability=0.50,
            pinhole_z_m=0.145,
        ),
    ),
    DemoPreset(
        id="high_speed",
        label="High-Speed Belt Stress Test",
        description=(
            "1.00 m/s belt with allow-miss policy so the 95 ms array-to-kick "
            "window stays visible. BUDGET_OPEN is expected at default delays."
        ),
        config=_base_config(
            v_belt_m_s=1.00,
            leak_spl_db=86.0,
            snr_db=20.0,
            background_below_leak_db=20.0,
            algorithm="dr",
            high_speed_policy="allow_miss",
            leak_probability=0.25,
            pinhole_z_m=0.067,
        ),
    ),
)

PRESET_BY_ID = {preset.id: preset for preset in PRESETS}
PRESET_IDS = tuple(preset.id for preset in PRESETS)


def list_presets() -> list[dict[str, Any]]:
    return [preset.to_dict() for preset in PRESETS]


def get_preset(preset_id: str) -> DemoPreset:
    try:
        return PRESET_BY_ID[str(preset_id)]
    except KeyError as exc:
        known = ", ".join(PRESET_IDS)
        raise KeyError(f"unknown preset {preset_id!r}; expected one of {known}") from exc


def resolved_config(preset: DemoPreset) -> SimConfig:
    cfg = config_from_dict({**SimConfig().to_dict(), **preset.config})
    validate_config(cfg)
    return cfg


def preset_config_updates(preset_id: str) -> dict[str, Any]:
    preset = get_preset(preset_id)
    cfg = resolved_config(preset)
    data = cfg.to_dict()
    return {key: data[key] for key in PRESET_CONFIG_KEYS}
