"""Deterministic MBD verification sweeps aligned with docs/VERIFICATION_PLAN.md."""

from __future__ import annotations

import json
import math
import subprocess
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

import numpy as np

from leak_sim import __version__
from leak_sim.acoustics import LeakSource, snapshot_matrix, spl_at_range
from leak_sim.array_geom import build_array
from leak_sim.assets import detect_asset_mode, sim_root
from leak_sim.beamforming import Beamformer
from leak_sim.config import SimConfig
from leak_sim.constants import (
    C_SOUND_M_S,
    D_KICK_M,
    F0_HZ,
    R0_M,
    SEED_DEFAULT,
    STAND_OFF_M,
)
from leak_sim.coords import leak_world_m
from leak_sim.rng import SeededRNG
from leak_sim.simulation import Simulation


ALGORITHMS = ("das", "dr", "clean")
ALGORITHM_LABELS = {"das": "DAS", "dr": "DAS+DR", "clean": "CLEAN"}

# Stationary pinhole poses on the inspection plane (Y, Z) metres.
LOCALIZATION_POSES_FULL = (
    {"id": "body_mid", "region": "can_body", "y_m": 0.100, "z_m": 0.067},
    {"id": "body_low", "region": "can_body", "y_m": 0.100, "z_m": 0.045},
    {"id": "body_high", "region": "can_body", "y_m": 0.100, "z_m": 0.090},
    {"id": "body_upstream", "region": "can_body", "y_m": 0.115, "z_m": 0.067},
    {"id": "body_downstream", "region": "can_body", "y_m": 0.085, "z_m": 0.067},
    {"id": "valve_rim", "region": "valve_rim", "y_m": 0.100, "z_m": 0.145},
    {"id": "valve_rim_high", "region": "valve_rim", "y_m": 0.100, "z_m": 0.155},
)
LOCALIZATION_POSES_SMOKE = (
    LOCALIZATION_POSES_FULL[0],
    LOCALIZATION_POSES_FULL[5],
)

NOISE_CASES_FULL = (
    {"id": "quiet", "snr_db": 30.0, "background_below_leak_db": 28.0},
    {"id": "nominal", "snr_db": 20.0, "background_below_leak_db": 20.0},
    {"id": "elevated", "snr_db": 12.0, "background_below_leak_db": 12.0},
    {"id": "factory", "snr_db": 8.0, "background_below_leak_db": 8.0},
    {"id": "harsh", "snr_db": 6.0, "background_below_leak_db": 6.0},
)
NOISE_CASES_SMOKE = (NOISE_CASES_FULL[1], NOISE_CASES_FULL[4])

CLASS_SPEEDS_FULL = (0.50, 0.75, 1.00)
CLASS_SPEEDS_SMOKE = (0.50,)
CLASS_SPL_FULL = (86.0, 76.0, 70.0)
CLASS_SPL_SMOKE = (86.0,)

GATES = {
    "localization_error_mm": 15.0,
    "detection_margin_db": 6.0,
    "reject_timing_error_ms": 10.0,
    "budget_margin_ms_050": 20.0,
    "t_available_050_ms": 190.0,
    "t_available_100_ms": 95.0,
    "frr_nominal": 0.0,
    "fnr_nominal": 0.0,
}


@dataclass
class SweepOptions:
    smoke: bool = False
    seed: int = SEED_DEFAULT
    grid_n: int = 65


def git_revision(repo: Path | None = None) -> str:
    root = repo or sim_root().parent
    try:
        out = subprocess.check_output(
            ["git", "rev-parse", "HEAD"],
            cwd=str(root),
            stderr=subprocess.DEVNULL,
            text=True,
        )
        return out.strip()
    except (OSError, subprocess.CalledProcessError):
        return "unknown"


def _jsonable(value: Any) -> Any:
    if isinstance(value, dict):
        return {str(k): _jsonable(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(v) for v in value]
    if isinstance(value, (np.floating,)):
        return float(value)
    if isinstance(value, (np.integer,)):
        return int(value)
    if isinstance(value, np.ndarray):
        return _jsonable(value.tolist())
    if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
        return None
    return value


def _stationary_map(
    *,
    y_m: float,
    z_m: float,
    leak_spl_db: float,
    snr_db: float,
    background_below_leak_db: float,
    algorithm: str,
    seed: int,
    grid_n: int,
    background_enabled: bool = True,
) -> dict[str, Any]:
    array = build_array()
    bf = Beamformer(
        array.positions_m,
        grid_n,
        F0_HZ,
        C_SOUND_M_S,
        algorithm=algorithm,
        rayleigh_m=array.rayleigh_m,
    )
    pos = leak_world_m(0.0, y_m, z_m, 0.0)
    src = LeakSource(pos, float(leak_spl_db), np.array([1.0, 0.0, 0.0]))
    bg_at_array = spl_at_range(86.0, STAND_OFF_M, R0_M, 1.3) - float(background_below_leak_db)
    rng = SeededRNG(seed)
    snapshots, _ = snapshot_matrix(
        [src],
        array.positions_m,
        f_hz=F0_HZ,
        c_sound_m_s=C_SOUND_M_S,
        alpha_db_per_m=1.3,
        snr_db=float(snr_db),
        background_enabled=background_enabled,
        background_spl_db=bg_at_array if background_enabled else -300.0,
        rng=rng,
        k_snapshots=1,
        nominal_leak_power=1e-4,
    )
    result = bf.beamform(snapshots=snapshots, source_xyz=src.position_m)
    peak_db = float(result.max_db)
    background_db = float(result.background_db)
    return {
        "peak_db": peak_db,
        "background_db": background_db,
        "threshold_db": 70.0,
        "margin_threshold_db": peak_db - 70.0,
        "margin_background_db": peak_db - background_db,
        "msr_db": float(result.msr_db),
        "loc_error_mm": None if result.loc_error_mm is None else float(result.loc_error_mm),
        "peak_y_m": float(result.peak_y_m),
        "peak_z_m": float(result.peak_z_m),
        "source_xyz_m": [float(v) for v in src.position_m],
        "compute_s": float(result.compute_s),
        "beamwidth_u_m": float(result.beamwidth_u_m),
        "beamwidth_v_m": float(result.beamwidth_v_m),
    }


def run_localization_sweep(opts: SweepOptions) -> dict[str, Any]:
    poses = LOCALIZATION_POSES_SMOKE if opts.smoke else LOCALIZATION_POSES_FULL
    rows: list[dict[str, Any]] = []
    for pose in poses:
        measured = _stationary_map(
            y_m=pose["y_m"],
            z_m=pose["z_m"],
            leak_spl_db=86.0,
            snr_db=20.0,
            background_below_leak_db=20.0,
            algorithm="dr",
            seed=opts.seed,
            grid_n=opts.grid_n,
        )
        err = measured["loc_error_mm"]
        rows.append(
            {
                **pose,
                "algorithm": "dr",
                "snr_db": 20.0,
                "leak_spl_db": 86.0,
                **measured,
                "pass": err is not None and err <= GATES["localization_error_mm"],
            }
        )
    errors = [float(r["loc_error_mm"]) for r in rows if r["loc_error_mm"] is not None]
    max_err = max(errors) if errors else None
    return {
        "metric": "M8",
        "unit": "mm",
        "gate_mm": GATES["localization_error_mm"],
        "algorithm": "dr",
        "snr_db": 20.0,
        "rows": rows,
        "max_error_mm": max_err,
        "mean_error_mm": float(np.mean(errors)) if errors else None,
        "pass": bool(rows) and all(r["pass"] for r in rows),
    }


def run_detection_margin_sweep(opts: SweepOptions) -> dict[str, Any]:
    noises = NOISE_CASES_SMOKE if opts.smoke else NOISE_CASES_FULL
    algorithms = ("dr",) if opts.smoke else ALGORITHMS
    rows: list[dict[str, Any]] = []
    for algo in algorithms:
        for noise in noises:
            measured = _stationary_map(
                y_m=0.100,
                z_m=0.067,
                leak_spl_db=86.0,
                snr_db=noise["snr_db"],
                background_below_leak_db=noise["background_below_leak_db"],
                algorithm=algo,
                seed=opts.seed,
                grid_n=opts.grid_n,
            )
            nominal = noise["id"] == "nominal" and algo == "dr"
            margin = measured["margin_threshold_db"]
            rows.append(
                {
                    "algorithm": algo,
                    "algorithm_label": ALGORITHM_LABELS[algo],
                    "noise_id": noise["id"],
                    "snr_db": noise["snr_db"],
                    "background_below_leak_db": noise["background_below_leak_db"],
                    **measured,
                    "pass": (margin >= GATES["detection_margin_db"]) if nominal else True,
                    "gate_applies": nominal,
                }
            )
    nominal_rows = [r for r in rows if r["gate_applies"]]
    return {
        "metric": "M9",
        "unit": "dB",
        "gate_db": GATES["detection_margin_db"],
        "rows": rows,
        "nominal_margin_db": None if not nominal_rows else nominal_rows[0]["margin_threshold_db"],
        "pass": bool(nominal_rows) and all(r["pass"] for r in nominal_rows),
    }


def _can_ids_from_logs(sim: Simulation, prefix: str) -> set[int]:
    ids: set[int] = set()
    for event in sim.control.state.logs:
        if event.message.startswith(prefix) and "can_id=" in event.message:
            token = event.message.split("can_id=")[1].split()[0]
            ids.add(int(token))
    return ids


def _finished(sim: Simulation, n: int) -> bool:
    done = (
        sim.control.state.pass_count
        + sim.control.state.leak_count
        + sim.control.state.miss_count
    )
    return sim.control.state.can_count >= n and done >= n


def _run_belt_trial(
    *,
    speed_m_s: float,
    leak_ids: Iterable[int],
    max_cans: int,
    leak_spl_db: float,
    snr_db: float,
    background_below_leak_db: float,
    algorithm: str,
    seed: int,
    policy: str,
) -> dict[str, Any]:
    leak_tuple = tuple(int(v) for v in leak_ids)
    cfg = SimConfig(
        auto_grid_fallback=False,
        max_cans=max_cans,
        leak_can_ids=leak_tuple,
        v_belt_m_s=float(speed_m_s),
        leak_spl_db=float(leak_spl_db),
        snr_db=float(snr_db),
        background_below_leak_db=float(background_below_leak_db),
        high_speed_policy=policy,
        algorithm=algorithm,
        seed=seed,
        continuous_spawn=True,
        leak_probability=0.0,
    )
    sim = Simulation(cfg)
    sim.reset()
    sim.start()
    timeout_s = max(8.0, 10.0 / max(float(speed_m_s), 0.1))
    sim.run_until(lambda s: _finished(s, max_cans), timeout_s=timeout_s)
    confirmed = _can_ids_from_logs(sim, "LEAK DETECTED")
    true_leaks = set(leak_tuple)
    spawned_ids = set(range(1, max_cans + 1))
    true_pass = spawned_ids - true_leaks
    false_reject_ids = sorted(confirmed & true_pass)
    missed_ids = sorted(true_leaks - confirmed)
    n_pass = max(len(true_pass), 1)
    n_leak = max(len(true_leaks), 1) if true_leaks else 0
    frr = (len(false_reject_ids) / len(true_pass)) if true_pass else 0.0
    fnr = (len(missed_ids) / len(true_leaks)) if true_leaks else 0.0
    contact_y = sim.kin.actuator.contact_y_m
    timing_error_ms = None
    if contact_y is not None and true_leaks:
        # Contact versus the kick station, converted with the live belt speed.
        timing_error_ms = abs(float(contact_y) - 0.005) / max(sim.cfg.v_belt_m_s, 1e-6) * 1000.0
    return {
        "requested_speed_m_s": float(speed_m_s),
        "applied_speed_m_s": float(sim.cfg.v_belt_m_s),
        "policy": policy,
        "leak_spl_db": float(leak_spl_db),
        "snr_db": float(snr_db),
        "background_below_leak_db": float(background_below_leak_db),
        "algorithm": algorithm,
        "max_cans": max_cans,
        "leak_can_ids": list(leak_tuple),
        "can_count": sim.control.state.can_count,
        "pass_count": sim.control.state.pass_count,
        "leak_count": sim.control.state.leak_count,
        "miss_count": sim.control.state.miss_count,
        "confirmed_ids": sorted(confirmed),
        "false_reject_ids": false_reject_ids,
        "missed_leak_ids": missed_ids,
        "frr": float(frr),
        "fnr": float(fnr),
        "n_pass_cans": len(true_pass),
        "n_leak_cans": len(true_leaks),
        "contact_y_m": None if contact_y is None else float(contact_y),
        "timing_error_ms": timing_error_ms,
        "budget_ok": bool(sim.control.budget_ok()),
        "t_available_ms": float(sim.control.t_available_s() * 1000.0),
        "finished": _finished(sim, max_cans),
        "_n_pass_guard": n_pass,
        "_n_leak_guard": n_leak,
    }


def run_classification_sweep(opts: SweepOptions) -> dict[str, Any]:
    speeds = CLASS_SPEEDS_SMOKE if opts.smoke else CLASS_SPEEDS_FULL
    spls = CLASS_SPL_SMOKE if opts.smoke else CLASS_SPL_FULL
    max_cans = 4 if opts.smoke else 6
    leak_ids = (2,) if opts.smoke else (2, 5)
    rows: list[dict[str, Any]] = []
    for speed in speeds:
        policy = "allow_miss" if speed >= 0.999 else "slow_belt"
        pass_trial = _run_belt_trial(
            speed_m_s=speed,
            leak_ids=(),
            max_cans=max_cans,
            leak_spl_db=86.0,
            snr_db=20.0,
            background_below_leak_db=20.0,
            algorithm="dr",
            seed=opts.seed,
            policy=policy,
        )
        pass_trial["scenario"] = "all_pass"
        rows.append(pass_trial)
        for spl in spls:
            mixed = _run_belt_trial(
                speed_m_s=speed,
                leak_ids=leak_ids,
                max_cans=max_cans,
                leak_spl_db=spl,
                snr_db=20.0,
                background_below_leak_db=20.0,
                algorithm="dr",
                seed=opts.seed,
                policy=policy,
            )
            mixed["scenario"] = "mixed"
            rows.append(mixed)
    nominal = [
        r
        for r in rows
        if abs(r["requested_speed_m_s"] - 0.50) < 1e-9
        and r["scenario"] == "mixed"
        and abs(r["leak_spl_db"] - 86.0) < 1e-9
    ]
    all_pass_nom = [
        r
        for r in rows
        if abs(r["requested_speed_m_s"] - 0.50) < 1e-9 and r["scenario"] == "all_pass"
    ]
    frr_nom = all_pass_nom[0]["frr"] if all_pass_nom else None
    fnr_nom = nominal[0]["fnr"] if nominal else None
    timing = nominal[0]["timing_error_ms"] if nominal else None
    gate_pass = (
        frr_nom is not None
        and fnr_nom is not None
        and frr_nom <= GATES["frr_nominal"]
        and fnr_nom <= GATES["fnr_nominal"]
        and all(r["finished"] for r in rows)
    )
    return {
        "metrics": ["FRR", "FNR", "M10", "M11"],
        "rows": [{k: v for k, v in r.items() if not k.startswith("_")} for r in rows],
        "nominal_frr": frr_nom,
        "nominal_fnr": fnr_nom,
        "nominal_timing_error_ms": timing,
        "pass": bool(gate_pass),
    }


def _profile_compute_ms(algorithm: str, grid_n: int, repeats: int) -> dict[str, float]:
    array = build_array()
    bf = Beamformer(
        array.positions_m,
        grid_n,
        F0_HZ,
        C_SOUND_M_S,
        algorithm=algorithm,
        rayleigh_m=array.rayleigh_m,
    )
    rng = SeededRNG(SEED_DEFAULT)
    src = LeakSource(leak_world_m(0.0, 0.100, 0.067, 0.0), 86.0, np.array([1.0, 0.0, 0.0]))
    bg = spl_at_range(86.0, STAND_OFF_M, R0_M, 1.3) - 20.0
    snapshots, _ = snapshot_matrix(
        [src],
        array.positions_m,
        f_hz=F0_HZ,
        c_sound_m_s=C_SOUND_M_S,
        alpha_db_per_m=1.3,
        snr_db=20.0,
        background_enabled=True,
        background_spl_db=bg,
        rng=rng,
        nominal_leak_power=1e-4,
    )
    for _ in range(2):
        bf.beamform(snapshots=snapshots, source_xyz=src.position_m)
        bf.scan_belt(snapshots)
    samples = []
    for _ in range(repeats):
        t0 = time.perf_counter()
        bf.beamform(snapshots=snapshots, source_xyz=src.position_m)
        bf.scan_belt(snapshots)
        samples.append((time.perf_counter() - t0) * 1000.0)
    arr = np.asarray(samples, dtype=np.float64)
    return {
        "median_ms": float(np.median(arr)),
        "p95_ms": float(np.percentile(arr, 95)),
        "max_ms": float(np.max(arr)),
        "mean_ms": float(np.mean(arr)),
    }


def run_latency_budget_sweep(opts: SweepOptions) -> dict[str, Any]:
    cfg = SimConfig(auto_grid_fallback=False, grid_n=opts.grid_n)
    algorithms = ("dr",) if opts.smoke else ALGORITHMS
    repeats = 4 if opts.smoke else 10
    compute_rows = []
    for algo in algorithms:
        stats = _profile_compute_ms(algo, opts.grid_n, repeats)
        compute_rows.append({"algorithm": algo, "algorithm_label": ALGORITHM_LABELS[algo], **stats})

    t_frame_ms = cfg.t_frame_s * 1000.0
    t_decide_ms = cfg.t_decide_s * 1000.0
    t_valve_ms = cfg.t_valve_s * 1000.0
    t_stroke_ms = cfg.t_stroke_contact_s * 1000.0
    t_margin_ms = cfg.t_margin_s * 1000.0
    t_act_ms = cfg.t_act_s * 1000.0

    algo_budgets = []
    for row in compute_rows:
        t_bf_ms = max(cfg.t_bf_s * 1000.0, row["p95_ms"])
        t_sense_ms = t_frame_ms + t_bf_ms + t_decide_ms
        t_need_ms = t_sense_ms + t_act_ms + t_margin_ms
        v_max = D_KICK_M / (t_need_ms / 1000.0)
        algo_budgets.append(
            {
                "algorithm": row["algorithm"],
                "algorithm_label": row["algorithm_label"],
                "T_frame_ms": t_frame_ms,
                "T_bf_ms": t_bf_ms,
                "T_bf_measured_p95_ms": row["p95_ms"],
                "T_bf_design_ms": cfg.t_bf_s * 1000.0,
                "T_decide_ms": t_decide_ms,
                "T_valve_ms": t_valve_ms,
                "T_stroke_contact_ms": t_stroke_ms,
                "T_act_ms": t_act_ms,
                "T_margin_ms": t_margin_ms,
                "T_sense_ms": t_sense_ms,
                "T_need_ms": t_need_ms,
                "v_max_m_s": float(v_max),
                "pretrigger_lead_ms": t_act_ms,
                "margin_050_ms": GATES["t_available_050_ms"] - t_need_ms,
                "margin_100_ms": GATES["t_available_100_ms"] - t_need_ms,
                "closes_050": (GATES["t_available_050_ms"] - t_need_ms) >= GATES["budget_margin_ms_050"],
                "closes_100": GATES["t_available_100_ms"] + 1e-9 >= t_need_ms,
            }
        )

    timing_trial = _run_belt_trial(
        speed_m_s=0.50,
        leak_ids=(3,) if not opts.smoke else (2,),
        max_cans=5 if not opts.smoke else 4,
        leak_spl_db=86.0,
        snr_db=20.0,
        background_below_leak_db=20.0,
        algorithm="dr",
        seed=opts.seed,
        policy="slow_belt",
    )
    high_speed = _run_belt_trial(
        speed_m_s=1.00,
        leak_ids=(2,),
        max_cans=3 if opts.smoke else 4,
        leak_spl_db=86.0,
        snr_db=20.0,
        background_below_leak_db=20.0,
        algorithm="dr",
        seed=opts.seed,
        policy="allow_miss",
    )

    dr_budget = next(b for b in algo_budgets if b["algorithm"] == "dr")
    timing_ok = (
        timing_trial["timing_error_ms"] is not None
        and timing_trial["timing_error_ms"] <= GATES["reject_timing_error_ms"]
    )
    return {
        "metrics": ["M11", "M12"],
        "design": {
            "T_frame_ms": t_frame_ms,
            "T_bf_ms": cfg.t_bf_s * 1000.0,
            "T_decide_ms": t_decide_ms,
            "T_valve_ms": t_valve_ms,
            "T_stroke_contact_ms": t_stroke_ms,
            "T_margin_ms": t_margin_ms,
            "T_need_ms": cfg.t_need_s * 1000.0,
            "T_act_ms": t_act_ms,
            "d_kick_mm": D_KICK_M * 1000.0,
        },
        "compute": compute_rows,
        "algorithms": algo_budgets,
        "nominal_timing": {k: v for k, v in timing_trial.items() if not k.startswith("_")},
        "high_speed_allow_miss": {k: v for k, v in high_speed.items() if not k.startswith("_")},
        "max_safe_speed_m_s": dr_budget["v_max_m_s"],
        "pretrigger_lead_ms": dr_budget["pretrigger_lead_ms"],
        "pass": bool(dr_budget["closes_050"] and timing_ok),
        "budget_open_at_1m_s": not dr_budget["closes_100"],
    }


def run_verification_sweep(*, smoke: bool = False, seed: int = SEED_DEFAULT) -> dict[str, Any]:
    opts = SweepOptions(smoke=smoke, seed=seed, grid_n=41 if smoke else 65)
    t0 = time.perf_counter()
    localization = run_localization_sweep(opts)
    detection = run_detection_margin_sweep(opts)
    classification = run_classification_sweep(opts)
    latency = run_latency_budget_sweep(opts)
    sections = {
        "localization": localization,
        "detection_margin": detection,
        "classification": classification,
        "latency_budget": latency,
    }
    gates = [
        {
            "id": "M8",
            "name": "Localization error",
            "pass": localization["pass"],
            "measured": localization["max_error_mm"],
            "gate": f"≤ {GATES['localization_error_mm']:.0f} mm",
            "unit": "mm",
        },
        {
            "id": "M9",
            "name": "Detection margin (nominal DAS+DR)",
            "pass": detection["pass"],
            "measured": detection["nominal_margin_db"],
            "gate": f"≥ {GATES['detection_margin_db']:.0f} dB",
            "unit": "dB",
        },
        {
            "id": "FRR",
            "name": "False-reject rate (nominal all-pass)",
            "pass": classification["nominal_frr"] == 0.0,
            "measured": classification["nominal_frr"],
            "gate": "0",
            "unit": "ratio",
        },
        {
            "id": "FNR",
            "name": "Missed-leak rate (nominal mixed line)",
            "pass": classification["nominal_fnr"] == 0.0,
            "measured": classification["nominal_fnr"],
            "gate": "0",
            "unit": "ratio",
        },
        {
            "id": "M11",
            "name": "Reject timing error at 0.50 m/s",
            "pass": (
                classification["nominal_timing_error_ms"] is not None
                and classification["nominal_timing_error_ms"] <= GATES["reject_timing_error_ms"]
            ),
            "measured": classification["nominal_timing_error_ms"],
            "gate": f"≤ {GATES['reject_timing_error_ms']:.0f} ms",
            "unit": "ms",
        },
        {
            "id": "M12",
            "name": "Latency budget margin at 0.50 m/s",
            "pass": latency["pass"],
            "measured": next(a["margin_050_ms"] for a in latency["algorithms"] if a["algorithm"] == "dr"),
            "gate": f"≥ {GATES['budget_margin_ms_050']:.0f} ms",
            "unit": "ms",
        },
    ]
    payload = {
        "title": "Stetho MBD verification sweep",
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "git_revision": git_revision(),
        "engine_version": __version__,
        "seed": seed,
        "smoke": smoke,
        "grid_n": opts.grid_n,
        "asset_mode": detect_asset_mode(),
        "elapsed_s": time.perf_counter() - t0,
        "gates": gates,
        "pass": all(g["pass"] for g in gates),
        "open_tbd": [
            "Aerosol_out Y pose unconfirmed in pushed CAD",
            "T_valve and T_stroke remain design-target defaults",
            "Hardware channel map unpublished; engine uses CAD port sort",
        ],
        "sections": sections,
    }
    return _jsonable(payload)


def _svg_escape(text: str) -> str:
    return (
        str(text)
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def _polyline(points: list[tuple[float, float]]) -> str:
    return " ".join(f"{x:.1f},{y:.1f}" for x, y in points)


def render_localization_svg(section: dict[str, Any]) -> str:
    rows = section["rows"]
    width, height = 720, 320
    left, right, top, bottom = 64, 24, 36, 56
    plot_w = width - left - right
    plot_h = height - top - bottom
    gate = float(section["gate_mm"])
    ymax = max(gate * 1.25, max((r["loc_error_mm"] or 0.0) for r in rows) * 1.25, 1.0)
    n = max(len(rows), 1)
    bar_w = plot_w / n * 0.62
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        '<rect width="100%" height="100%" fill="#0d0e10"/>',
        '<text x="24" y="22" fill="#f2f3f5" font-family="Inter, sans-serif" font-size="14">Localization error (mm) — DAS+DR, SNR 20 dB</text>',
        f'<line x1="{left}" y1="{top}" x2="{left}" y2="{top + plot_h}" stroke="#747984"/>',
        f'<line x1="{left}" y1="{top + plot_h}" x2="{left + plot_w}" y2="{top + plot_h}" stroke="#747984"/>',
    ]
    gate_y = top + plot_h - (gate / ymax) * plot_h
    parts.append(
        f'<line x1="{left}" y1="{gate_y:.1f}" x2="{left + plot_w}" y2="{gate_y:.1f}" stroke="#e5a93c" stroke-dasharray="4 3"/>'
    )
    parts.append(
        f'<text x="{left + plot_w - 4}" y="{gate_y - 6:.1f}" fill="#e5a93c" font-size="11" text-anchor="end" font-family="Inter, sans-serif">gate {gate:.0f} mm</text>'
    )
    for i, row in enumerate(rows):
        err = float(row["loc_error_mm"] or 0.0)
        x = left + (i + 0.5) * (plot_w / n) - bar_w / 2
        h = (err / ymax) * plot_h
        y = top + plot_h - h
        color = "#4cc38a" if row["pass"] else "#f05a5f"
        parts.append(f'<rect x="{x:.1f}" y="{y:.1f}" width="{bar_w:.1f}" height="{h:.1f}" fill="{color}"/>')
        parts.append(
            f'<text x="{x + bar_w / 2:.1f}" y="{top + plot_h + 16}" fill="#a4a9b3" font-size="10" text-anchor="middle" font-family="Inter, sans-serif">{_svg_escape(row["id"])}</text>'
        )
        parts.append(
            f'<text x="{x + bar_w / 2:.1f}" y="{y - 4:.1f}" fill="#f2f3f5" font-size="10" text-anchor="middle" font-family="Inter, sans-serif">{err:.1f}</text>'
        )
    parts.append(
        f'<text x="16" y="{top + plot_h / 2:.1f}" fill="#a4a9b3" font-size="11" transform="rotate(-90 16 {top + plot_h / 2:.1f})" font-family="Inter, sans-serif">mm</text>'
    )
    parts.append("</svg>")
    return "\n".join(parts)


def render_detection_svg(section: dict[str, Any]) -> str:
    rows = section["rows"]
    width, height = 720, 340
    left, right, top, bottom = 64, 24, 36, 64
    plot_w = width - left - right
    plot_h = height - top - bottom
    noises = []
    for row in rows:
        if row["noise_id"] not in noises:
            noises.append(row["noise_id"])
    algos = []
    for row in rows:
        if row["algorithm"] not in algos:
            algos.append(row["algorithm"])
    ymax = max(GATES["detection_margin_db"] * 1.4, max(r["margin_background_db"] for r in rows) * 1.15, 8.0)
    ymin = min(0.0, min(r["margin_background_db"] for r in rows) - 1.0)
    span = max(ymax - ymin, 1.0)
    colors = {"das": "#5b9dff", "dr": "#4cc38a", "clean": "#e5a93c"}
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        '<rect width="100%" height="100%" fill="#0d0e10"/>',
        '<text x="24" y="22" fill="#f2f3f5" font-family="Inter, sans-serif" font-size="14">Peak-to-background margin vs factory noise</text>',
        f'<line x1="{left}" y1="{top}" x2="{left}" y2="{top + plot_h}" stroke="#747984"/>',
        f'<line x1="{left}" y1="{top + plot_h}" x2="{left + plot_w}" y2="{top + plot_h}" stroke="#747984"/>',
    ]
    gate_y = top + plot_h - ((GATES["detection_margin_db"] - ymin) / span) * plot_h
    parts.append(
        f'<line x1="{left}" y1="{gate_y:.1f}" x2="{left + plot_w}" y2="{gate_y:.1f}" stroke="#e5a93c" stroke-dasharray="4 3"/>'
    )
    n = max(len(noises), 1)
    for algo in algos:
        pts = []
        for i, noise_id in enumerate(noises):
            match = next(r for r in rows if r["algorithm"] == algo and r["noise_id"] == noise_id)
            x = left + (i + 0.5) * (plot_w / n)
            y = top + plot_h - ((match["margin_background_db"] - ymin) / span) * plot_h
            pts.append((x, y))
            parts.append(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="3.5" fill="{colors.get(algo, "#f2f3f5")}"/>')
        if len(pts) >= 2:
            parts.append(
                f'<polyline fill="none" stroke="{colors.get(algo, "#f2f3f5")}" stroke-width="2" points="{_polyline(pts)}"/>'
            )
    for i, noise_id in enumerate(noises):
        x = left + (i + 0.5) * (plot_w / n)
        parts.append(
            f'<text x="{x:.1f}" y="{top + plot_h + 18}" fill="#a4a9b3" font-size="11" text-anchor="middle" font-family="Inter, sans-serif">{_svg_escape(noise_id)}</text>'
        )
    legend_x = left
    for algo in algos:
        parts.append(f'<rect x="{legend_x}" y="{height - 22}" width="10" height="10" fill="{colors.get(algo, "#f2f3f5")}"/>')
        parts.append(
            f'<text x="{legend_x + 14}" y="{height - 13}" fill="#a4a9b3" font-size="11" font-family="Inter, sans-serif">{ALGORITHM_LABELS[algo]}</text>'
        )
        legend_x += 90
    parts.append("</svg>")
    return "\n".join(parts)


def render_latency_svg(section: dict[str, Any]) -> str:
    budget = next(a for a in section["algorithms"] if a["algorithm"] == "dr")
    terms = [
        ("T_frame", budget["T_frame_ms"], "#5b9dff"),
        ("T_bf", budget["T_bf_ms"], "#2cc990"),
        ("T_decide", budget["T_decide_ms"], "#9c7ce8"),
        ("T_valve", budget["T_valve_ms"], "#e5a93c"),
        ("T_stroke", budget["T_stroke_contact_ms"], "#f05a5f"),
        ("T_margin", budget["T_margin_ms"], "#a4a9b3"),
    ]
    width, height = 760, 312
    left, right, top, bottom = 64, 36, 44, 56
    plot_w = width - left - right
    plot_h = height - top - bottom
    xmax = max(190.0, budget["T_need_ms"] * 1.15)
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="0 0 {width} {height}">',
        '<rect width="100%" height="100%" fill="#0d0e10"/>',
        '<text x="24" y="22" fill="#f2f3f5" font-family="Inter, sans-serif" font-size="14">95 mm latency budget breakdown (DAS+DR)</text>',
        f'<line x1="{left}" y1="{top + plot_h}" x2="{left + plot_w}" y2="{top + plot_h}" stroke="#747984"/>',
    ]
    x = left
    bar_y = top + 48
    bar_h = 36
    for name, ms, color in terms:
        w = (ms / xmax) * plot_w
        parts.append(f'<rect x="{x:.1f}" y="{bar_y}" width="{max(w, 0.5):.1f}" height="{bar_h}" fill="{color}"/>')
        if w > 28:
            parts.append(
                f'<text x="{x + w / 2:.1f}" y="{bar_y + 23}" fill="#0b0c0e" font-size="10" text-anchor="middle" font-family="Inter, sans-serif">{ms:.1f}</text>'
            )
        x += w
    for ceiling, label, color in (
        (95.0, "95 ms @ 1.0 m/s", "#f05a5f"),
        (190.0, "190 ms @ 0.5 m/s", "#4cc38a"),
    ):
        cx = left + (ceiling / xmax) * plot_w
        parts.append(f'<line x1="{cx:.1f}" y1="{top + 20}" x2="{cx:.1f}" y2="{top + plot_h}" stroke="{color}" stroke-dasharray="4 3"/>')
        anchor = "end" if ceiling >= 190.0 else "middle"
        tx = cx - 4 if ceiling >= 190.0 else cx
        parts.append(
            f'<text x="{tx:.1f}" y="{top + 16}" fill="{color}" font-size="11" text-anchor="{anchor}" font-family="Inter, sans-serif">{label}</text>'
        )
    legend_x = left
    for name, ms, color in terms:
        parts.append(f'<rect x="{legend_x}" y="{height - 28}" width="10" height="10" fill="{color}"/>')
        parts.append(
            f'<text x="{legend_x + 14}" y="{height - 19}" fill="#a4a9b3" font-size="11" font-family="Inter, sans-serif">{name} {ms:.1f} ms</text>'
        )
        legend_x += 114
    parts.append("</svg>")
    return "\n".join(parts)


def _fmt(value: Any, digits: int = 2) -> str:
    if value is None:
        return "—"
    if isinstance(value, bool):
        return "PASS" if value else "FAIL"
    if isinstance(value, (int, np.integer)):
        return str(int(value))
    try:
        return f"{float(value):.{digits}f}"
    except (TypeError, ValueError):
        return str(value)


def render_report_markdown(results: dict[str, Any], chart_names: dict[str, str] | None = None) -> str:
    charts = chart_names or {}
    loc = results["sections"]["localization"]
    det = results["sections"]["detection_margin"]
    clf = results["sections"]["classification"]
    lat = results["sections"]["latency_budget"]
    lines = [
        "# Stetho MBD Verification Report",
        "",
        "| Field | Value |",
        "|---|---|",
        f"| Generated (UTC) | `{results['generated_utc']}` |",
        f"| Git revision | `{results['git_revision']}` |",
        f"| Engine version | `{results['engine_version']}` |",
        f"| Seed | `{results['seed']}` |",
        f"| Grid | `{results['grid_n']} × {results['grid_n']}` |",
        f"| Asset mode | `{results['asset_mode']}` |",
        f"| Sweep mode | `{'smoke' if results['smoke'] else 'full'}` |",
        f"| Overall | **{'PASS' if results['pass'] else 'FAIL'}** |",
        "",
        "Units: millimetres, milliseconds, dB, m/s. Gates follow `docs/VERIFICATION_PLAN.md`.",
        "",
        "## Pass / fail summary",
        "",
        "| ID | Metric | Measured | Gate | Result |",
        "|---|---|---:|---|---|",
    ]
    for gate in results["gates"]:
        measured = gate["measured"]
        digits = 3 if gate["unit"] == "ratio" else 2
        lines.append(
            f"| {gate['id']} | {gate['name']} | {_fmt(measured, digits)} {gate['unit']} | {gate['gate']} | {'PASS' if gate['pass'] else 'FAIL'} |"
        )
    lines += [
        "",
        "## Localization error (M8)",
        "",
        f"Maximum error **{_fmt(loc['max_error_mm'])} mm** against a **{loc['gate_mm']:.0f} mm** gate at SNR 20 dB, stationary DAS+DR.",
        "",
        "| Pose | Region | Y (mm) | Z (mm) | Error (mm) | Peak (dB) | Result |",
        "|---|---|---:|---:|---:|---:|---|",
    ]
    for row in loc["rows"]:
        lines.append(
            f"| {row['id']} | {row['region']} | {row['y_m']*1000:.1f} | {row['z_m']*1000:.1f} | {_fmt(row['loc_error_mm'])} | {_fmt(row['peak_db'], 1)} | {'PASS' if row['pass'] else 'FAIL'} |"
        )
    if charts.get("localization"):
        lines += ["", f"![Localization error]({charts['localization']})", ""]
    lines += [
        "## Detection margin (M9)",
        "",
        "Peak-to-threshold margin and MSR across algorithms and factory ambient cases. The M9 gate applies to the nominal DAS+DR leak.",
        "",
        "| Algorithm | Noise | SNR (dB) | Floor below leak (dB) | Peak (dB) | Margin vs 70 dB | Peak−bg (dB) | MSR (dB) |",
        "|---|---|---:|---:|---:|---:|---:|---:|",
    ]
    for row in det["rows"]:
        lines.append(
            f"| {row['algorithm_label']} | {row['noise_id']} | {row['snr_db']:.0f} | {row['background_below_leak_db']:.0f} | {_fmt(row['peak_db'], 1)} | {_fmt(row['margin_threshold_db'], 1)} | {_fmt(row['margin_background_db'], 1)} | {_fmt(row['msr_db'], 1)} |"
        )
    if charts.get("detection"):
        lines += ["", f"![Peak-to-background margin vs noise]({charts['detection']})", ""]
    lines += [
        "## Classification rates (FRR / FNR)",
        "",
        "Closed-loop belt trials. FRR is false rejects among pass cans. FNR is missed leaks among leaking cans. Speeds above the live budget use `allow_miss` so the requested belt speed is actually applied.",
        "",
        "| Scenario | Speed (m/s) | Applied (m/s) | Leak SPL (dB) | Cans | FRR | FNR | Timing error (ms) | Budget |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---|",
    ]
    for row in clf["rows"]:
        lines.append(
            f"| {row['scenario']} | {row['requested_speed_m_s']:.2f} | {row['applied_speed_m_s']:.3f} | {row['leak_spl_db']:.0f} | {row['max_cans']} | {_fmt(row['frr'], 3)} | {_fmt(row['fnr'], 3)} | {_fmt(row['timing_error_ms'], 2)} | {'closed' if row['budget_ok'] else 'open'} |"
        )
    lines += [
        "",
        "## 95 mm latency budget",
        "",
        f"Array-to-kick travel is **{lat['design']['d_kick_mm']:.1f} mm**. At 0.50 m/s the ceiling is **190 ms**; at 1.00 m/s it is **95 ms**.",
        "",
        f"- Maximum safe conveyor speed (DAS+DR, measured/design `T_need`): **{_fmt(lat['max_safe_speed_m_s'], 3)} m/s**",
        f"- Required pre-trigger lead time (`T_act = T_valve + T_stroke_contact`): **{_fmt(lat['pretrigger_lead_ms'], 1)} ms**",
        f"- Budget at 1.00 m/s: **{'OPEN' if lat['budget_open_at_1m_s'] else 'closed'}**",
        "",
        "| Algorithm | T_frame (ms) | T_bf (ms) | T_decide (ms) | T_act (ms) | T_margin (ms) | T_need (ms) | Margin @ 0.50 m/s | Margin @ 1.00 m/s | v_max (m/s) |",
        "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ]
    for row in lat["algorithms"]:
        lines.append(
            f"| {row['algorithm_label']} | {_fmt(row['T_frame_ms'], 1)} | {_fmt(row['T_bf_ms'], 1)} | {_fmt(row['T_decide_ms'], 1)} | {_fmt(row['T_act_ms'], 1)} | {_fmt(row['T_margin_ms'], 1)} | {_fmt(row['T_need_ms'], 1)} | {_fmt(row['margin_050_ms'], 1)} | {_fmt(row['margin_100_ms'], 1)} | {_fmt(row['v_max_m_s'], 3)} |"
        )
    if charts.get("latency"):
        lines += ["", f"![Latency budget breakdown]({charts['latency']})", ""]
    nom = lat["nominal_timing"]
    lines += [
        "",
        f"Nominal closed-loop reject at 0.50 m/s: contact Y = `{_fmt((nom.get('contact_y_m') or 0.0)*1000, 2)} mm`, timing error `{_fmt(nom.get('timing_error_ms'), 2)} ms`.",
        "",
        "## Open TBD items",
        "",
    ]
    for item in results["open_tbd"]:
        lines.append(f"- {item}")
    lines += [
        "",
        "## How to reproduce",
        "",
        "```bash",
        "cd 3d_leak_sim",
        "python3 scripts/run_verification.py --out ../docs/verification_out",
        "```",
        "",
    ]
    return "\n".join(lines) + "\n"


def write_verification_outputs(results: dict[str, Any], out_dir: Path) -> dict[str, Path]:
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    assets = out_dir / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    loc_svg = assets / "localization_error.svg"
    det_svg = assets / "detection_margin.svg"
    lat_svg = assets / "latency_budget.svg"
    loc_svg.write_text(render_localization_svg(results["sections"]["localization"]), encoding="utf-8")
    det_svg.write_text(render_detection_svg(results["sections"]["detection_margin"]), encoding="utf-8")
    lat_svg.write_text(render_latency_svg(results["sections"]["latency_budget"]), encoding="utf-8")
    json_path = out_dir / "verification_results.json"
    report_path = out_dir / "verification_report.md"
    json_path.write_text(json.dumps(results, indent=2, sort_keys=False) + "\n", encoding="utf-8")
    report_path.write_text(
        render_report_markdown(
            results,
            {
                "localization": "assets/localization_error.svg",
                "detection": "assets/detection_margin.svg",
                "latency": "assets/latency_budget.svg",
            },
        ),
        encoding="utf-8",
    )
    return {
        "json": json_path,
        "report": report_path,
        "localization_svg": loc_svg,
        "detection_svg": det_svg,
        "latency_svg": lat_svg,
    }
