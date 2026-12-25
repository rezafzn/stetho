"""Deterministic simulation clock tying kinematics, acoustics, and control."""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from leak_sim.acoustics import LeakSource, csm_from_snapshots, snapshot_matrix
from leak_sim.array_geom import ArrayGeometry, alias_flag, build_array
from leak_sim.beamforming import Beamformer, BeamformResult
from leak_sim.config import SimConfig, validate_config
from leak_sim.constants import DT_KIN_S, DT_PUBLISH_S, R0_M, STAND_OFF_M
from leak_sim.control import LINE_IDLE, LINE_PAUSED, LINE_RUNNING, Controller
from leak_sim.assets import detect_asset_mode
from leak_sim.kinematics import CAN_IN_WINDOW, LineKinematics
from leak_sim.rng import SeededRNG
from leak_sim.telemetry import (
    LOG_SNAPSHOT_MAX,
    encode_map_b64,
    reject_rate_pct,
    serialize_log_event,
)


# Nominal received leak power at the array, used as the SNR reference when no leak is present.
def _nominal_leak_power(cfg: SimConfig) -> float:
    from leak_sim.acoustics import pressure_amplitude_pa, spl_at_range

    spl = spl_at_range(cfg.leak_spl_db, STAND_OFF_M, R0_M, cfg.alpha_db_per_m)
    p = pressure_amplitude_pa(spl)
    return float(p * p)


@dataclass
class AcousticFrame:
    result: BeamformResult | None = None
    csm: np.ndarray | None = None
    t_s: float = 0.0
    compute_s: float = 0.0


class Simulation:
    def __init__(self, cfg: SimConfig | None = None) -> None:
        self.cfg = cfg.copy() if cfg is not None else SimConfig()
        validate_config(self.cfg)
        self.rng = SeededRNG(self.cfg.seed)
        self.array: ArrayGeometry = self._build_array()
        self.beamformer = self._build_beamformer()
        self.kin = LineKinematics(self.cfg)
        self.kin.rng = self.rng
        self.control = Controller(self.cfg)
        self.t_sim_s = 0.0
        self.seq = 0
        self.running = False
        self.paused = False
        self._accum_pub = 0.0
        self._accum_ac = 0.0
        self.acoustic = AcousticFrame()
        self.crosshair: tuple[int, int] | None = None
        self.last_compute_s = 0.0
        self.grid_fallback = False
        self.active_preset: str | None = None
        self._applying_preset = False
        self.control.log(0.0, "info", "SIM init Aerosol_out TBD default (0, -430, 67) mm")

    def _build_array(self) -> ArrayGeometry:
        layout = self.cfg.array_layout
        n = self.cfg.n_mics
        if layout == "cad" and n < 64:
            layout = "subset"
        return build_array(
            layout=layout,
            n_mics=n,
            spiral_aperture_m=self.cfg.spiral_aperture_m,
            c_sound_m_s=self.cfg.c_sound_m_s,
            f_hz=self.cfg.f_hz,
        )

    def _build_beamformer(self) -> Beamformer:
        return Beamformer(
            mic_xyz=self.array.positions_m,
            grid_n=self.cfg.grid_n,
            f_hz=self.cfg.f_hz,
            c_sound_m_s=self.cfg.c_sound_m_s,
            algorithm=self.cfg.algorithm,
            clean_gain=self.cfg.clean_gain,
            clean_iterations=self.cfg.clean_iterations,
            rayleigh_m=self.array.rayleigh_m,
            alpha_db_per_m=self.cfg.alpha_db_per_m,
        )

    def reset(self) -> None:
        seed = self.cfg.seed
        self.rng.reset(seed)
        self.kin.reset()
        self.kin.rng = self.rng
        self.control.reset()
        self.t_sim_s = 0.0
        self.seq = 0
        self.running = False
        self.paused = False
        self._accum_pub = 0.0
        self._accum_ac = 0.0
        self.acoustic = AcousticFrame()
        self.crosshair = None
        self.kin.maybe_spawn()

    def start(self) -> None:
        if not self.kin.cans and (self.cfg.max_cans is None or self.kin.spawned == 0):
            self.kin.maybe_spawn()
        self.running = True
        self.paused = False
        self.control.log(self.t_sim_s, "info", "RUN start")
        if not self.control.budget_ok():
            applied = self.control.apply_speed_policy(self.cfg.v_belt_m_s, self.t_sim_s)
            self.cfg.v_belt_m_s = applied
            self.kin.cfg.v_belt_m_s = applied

    def pause(self) -> None:
        self.paused = True
        self.running = False
        self.control.log(self.t_sim_s, "info", "PAUSE")

    def apply_config(self, updates: dict) -> None:
        old_speed = self.cfg.v_belt_m_s
        old_grid = self.cfg.grid_n
        old_mics = (self.cfg.n_mics, self.cfg.array_layout, self.cfg.f_hz)
        watched = {
            "threshold_db": self.cfg.threshold_db,
            "algorithm": self.cfg.algorithm,
            "f_hz": self.cfg.f_hz,
            "v_belt_m_s": self.cfg.v_belt_m_s,
            "snr_db": self.cfg.snr_db,
        }
        self.cfg = self.cfg.patch(updates)
        validate_config(self.cfg)
        self.kin.cfg = self.cfg
        self.control.cfg = self.cfg
        if not self._applying_preset:
            self.active_preset = None
        if "seed" in updates:
            self.rng.reset(self.cfg.seed)
        if "pinhole_z_m" in updates or "pinhole_angle_deg" in updates:
            self.kin.apply_pinhole()
        if self.cfg.grid_n != old_grid or (self.cfg.n_mics, self.cfg.array_layout, self.cfg.f_hz) != old_mics:
            self.array = self._build_array()
            self.beamformer = self._build_beamformer()
        else:
            self.beamformer.set_algorithm(self.cfg.algorithm)
        if "v_belt_m_s" in updates:
            requested = float(updates["v_belt_m_s"])
            applied = self.control.apply_speed_policy(requested, self.t_sim_s)
            self.cfg.v_belt_m_s = applied
            self.kin.cfg.v_belt_m_s = applied
            if abs(applied - old_speed) > 1e-12:
                self.control.recompute_fire_on_speed_change(self.kin, self.t_sim_s)
        changes: list[str] = []
        if "threshold_db" in updates and abs(self.cfg.threshold_db - float(watched["threshold_db"])) > 1e-12:
            changes.append(f"threshold={self.cfg.threshold_db:.1f} dB")
        if "algorithm" in updates and self.cfg.algorithm != watched["algorithm"]:
            changes.append(f"algorithm={self.cfg.algorithm}")
        if "f_hz" in updates and abs(self.cfg.f_hz - float(watched["f_hz"])) > 1e-9:
            changes.append(f"f={self.cfg.f_hz/1000:.1f} kHz")
        if "v_belt_m_s" in updates and abs(self.cfg.v_belt_m_s - float(watched["v_belt_m_s"])) > 1e-12:
            changes.append(f"belt={self.cfg.v_belt_m_s:.3f} m/s")
        if "snr_db" in updates and abs(self.cfg.snr_db - float(watched["snr_db"])) > 1e-12:
            changes.append(f"snr={self.cfg.snr_db:.1f} dB")
        if changes:
            self.control.log(
                self.t_sim_s,
                "info",
                "CONFIG " + ", ".join(changes),
                category="CONFIG",
            )

    def apply_preset(self, preset_id: str, resume: bool | None = None) -> dict:
        from leak_sim.presets import get_preset, preset_config_updates

        preset = get_preset(preset_id)
        was_running = self.running and not self.paused
        if resume is None:
            resume = was_running
        self.reset()
        self._applying_preset = True
        try:
            self.apply_config(preset_config_updates(preset.id))
        finally:
            self._applying_preset = False
        self.active_preset = preset.id
        self.control.log(
            self.t_sim_s,
            "info",
            (
                f"CONFIG preset={preset.id} {preset.label} "
                f"belt={self.cfg.v_belt_m_s:.2f} m/s "
                f"spl={self.cfg.leak_spl_db:.1f} dB "
                f"snr={self.cfg.snr_db:.1f} dB "
                f"algorithm={self.cfg.algorithm}"
            ),
            category="CONFIG",
        )
        if resume:
            self.start()
        return {
            "ok": True,
            "preset": preset.to_dict(),
            "config": self.cfg.to_dict(),
            "active_preset": self.active_preset,
            "t_sim_s": self.t_sim_s,
        }

    def clear_log(self) -> None:
        self.control.clear_logs(self.t_sim_s)

    def set_speed(self, v_belt_m_s: float) -> None:
        self.apply_config({"v_belt_m_s": float(v_belt_m_s)})

    def set_threshold(self, threshold_db: float) -> None:
        self.apply_config({"threshold_db": float(threshold_db)})

    def inject_leak(self, can_id: int, spl_db: float) -> None:
        self.kin.inject_leak(can_id, spl_db)
        self.control.log(self.t_sim_s, "info", f"INJECT leak can_id={can_id} spl={spl_db:.1f} dB")

    def spawn_can(self, leak: bool = False, spl_db: float | None = None):
        can = self.kin.spawn_can(leak=leak, spl_db=self.cfg.leak_spl_db if leak and spl_db is None else spl_db)
        kind = "LEAK" if leak else "NORMAL"
        self.control.log(self.t_sim_s, "info", f"SPAWN {kind} can_id={can.can_id}")
        return can

    def step_once(self) -> None:
        """Advance one 25 Hz publish interval, then restore pause/idle if needed."""
        resume_hold = self.paused or not self.running
        self.running = True
        self.paused = False
        remaining = DT_PUBLISH_S
        while remaining > 1e-12:
            dt = min(DT_KIN_S, remaining)
            self._step_kin(dt)
            remaining -= dt
        self.seq += 1
        if resume_hold:
            self.paused = True
            self.running = False

    def set_crosshair(self, u_index: int, v_index: int) -> None:
        self.crosshair = (int(u_index), int(v_index))
        if self.acoustic.result is not None and self.acoustic.csm is not None:
            src = self._known_source()
            self.acoustic.result = self.beamformer.beamform(
                self.acoustic.csm, source_xyz=src, crosshair=self.crosshair
            )

    def step_publish(self) -> None:
        """Advance one 25 Hz publish interval using 1 ms kinematic substeps."""
        if self.paused or not self.running:
            return
        remaining = DT_PUBLISH_S
        while remaining > 1e-12:
            dt = min(DT_KIN_S, remaining)
            self._step_kin(dt)
            remaining -= dt
        self.seq += 1

    def advance(self, duration_s: float) -> None:
        """Advance simulation time on the 1 ms kinematic step."""
        if not self.running:
            self.start()
        remaining = float(duration_s)
        while remaining > 1e-12:
            dt = min(DT_KIN_S, remaining)
            if self.paused or not self.running:
                break
            self._step_kin(dt)
            remaining -= dt

    def run_for(self, duration_s: float) -> None:
        self.advance(duration_s)

    def run_until(self, predicate, timeout_s: float = 20.0) -> bool:
        if not self.running:
            self.start()
        t_end = self.t_sim_s + timeout_s
        while self.t_sim_s < t_end:
            if predicate(self):
                return True
            self.step_publish()
        return bool(predicate(self))

    def _step_kin(self, dt: float) -> None:
        self.t_sim_s += dt
        self.kin.integrate(dt, self.t_sim_s)
        self.kin.maybe_spawn()
        self.control.update_windows(self.kin, self.t_sim_s)
        self._accum_ac += dt
        if self._accum_ac + 1e-12 >= DT_PUBLISH_S:
            self._accum_ac -= DT_PUBLISH_S
            self._acoustic_update()
        self.control.issue_fires(self.kin, self.t_sim_s)
        self.control.update_outcomes(self.kin, self.t_sim_s)

    def _sources(self) -> list[LeakSource]:
        sources: list[LeakSource] = []
        # Mid-frame source position: cans move during the 40 ms publish window.
        for can in self.kin.cans:
            if can.leak and can.x_m <= 1e-6:
                spl = can.leak_spl_db if can.leak_spl_db is not None else self.cfg.leak_spl_db
                pos = can.leak_position_m()
                sources.append(
                    LeakSource(
                        position_m=pos,
                        spl_db=float(spl),
                        normal=can.leak_normal(),
                        directivity_n=self.cfg.directivity_n,
                        directivity_g_min=self.cfg.directivity_g_min,
                    )
                )
        return sources

    def _known_source(self) -> np.ndarray | None:
        srcs = self._sources()
        if len(srcs) == 1:
            return srcs[0].position_m
        for can in self.kin.cans:
            if can.state == CAN_IN_WINDOW and can.leak:
                return can.leak_position_m()
        return None

    def _acoustic_update(self) -> None:
        sources = self._sources()
        # Background is defined at the array, 20 dB below nominal received leak.
        from leak_sim.acoustics import spl_at_range

        bg_at_array = spl_at_range(self.cfg.leak_spl_db, STAND_OFF_M, R0_M, self.cfg.alpha_db_per_m)
        bg_at_array -= self.cfg.background_below_leak_db
        x, _ = snapshot_matrix(
            sources,
            self.array.positions_m,
            f_hz=self.cfg.f_hz,
            c_sound_m_s=self.cfg.c_sound_m_s,
            alpha_db_per_m=self.cfg.alpha_db_per_m,
            snr_db=self.cfg.snr_db,
            background_enabled=self.cfg.background_enabled,
            background_spl_db=bg_at_array if self.cfg.background_enabled else -300.0,
            rng=self.rng,
            k_snapshots=self.cfg.snapshots_k,
            nominal_leak_power=_nominal_leak_power(self.cfg),
        )
        csm = csm_from_snapshots(x)
        result = self.beamformer.beamform(
            csm, source_xyz=self._known_source(), crosshair=self.crosshair, snapshots=x
        )
        self.last_compute_s = result.compute_s
        if (
            self.cfg.auto_grid_fallback
            and self.cfg.grid_n == 65
            and result.compute_s > 0.020
        ):
            self.cfg.grid_n = 41
            self.beamformer = self._build_beamformer()
            self.grid_fallback = True
            result = self.beamformer.beamform(
                csm, source_xyz=self._known_source(), crosshair=self.crosshair, snapshots=x
            )
            self.last_compute_s = result.compute_s
        self.acoustic = AcousticFrame(result=result, csm=csm, t_s=self.t_sim_s, compute_s=result.compute_s)
        belt_db, belt_y, belt_z = self.beamformer.scan_belt(x)
        # Prefer the belt-line peak when it is stronger than the plane sidelobe
        # floor; otherwise fall back to the published map peak.
        if belt_db >= result.max_db - 1.0:
            # Belt scan refines Y for association; keep the 2D map Z so valve/bottom
            # pinholes are not forced back to the 67 mm mid-body height.
            peak_db, peak_y, peak_z = belt_db, belt_y, result.peak_z_m
        else:
            peak_db, peak_y, peak_z = result.max_db, result.peak_y_m, result.peak_z_m
        self.control.associate_and_confirm(
            self.kin,
            self.t_sim_s,
            peak_db=peak_db,
            peak_y_m=peak_y,
            peak_z_m=peak_z,
            background_db=result.background_db,
            predictive=self.cfg.high_speed_policy == "predictive_fire",
        )

    def snapshot(self) -> dict:
        ac = self.acoustic.result
        n = self.cfg.grid_n
        empty = np.full((n, n), -120.0, dtype=np.float32)
        map_db = ac.map_db if ac is not None else empty
        prof_u = ac.profile_u_db if ac is not None else empty[n // 2]
        prof_v = ac.profile_v_db if ac is not None else empty[:, n // 2]
        if ac is not None and self.crosshair is not None:
            cu, cv = self.crosshair
            cu = int(np.clip(cu, 0, n - 1))
            cv = int(np.clip(cv, 0, n - 1))
            prof_u = map_db[cv, :]
            prof_v = map_db[:, cu]
            cross = {"u_index": cu, "v_index": cv}
        elif ac is not None:
            cross = {"u_index": ac.peak_index[0], "v_index": ac.peak_index[1]}
        elif self.crosshair is not None:
            cross = {"u_index": int(self.crosshair[0]), "v_index": int(self.crosshair[1])}
        else:
            cross = {"u_index": n // 2, "v_index": n // 2}

        v = self.cfg.v_belt_m_s
        t_av = self.control.t_available_s(v)
        t_need = self.cfg.t_need_s
        line = self.control.line_state_for(self.running, self.paused)
        cans = []
        for can in self.kin.cans:
            leak_xyz = can.leak_position_m().tolist() if can.leak else None
            cans.append(
                {
                    "can_id": can.can_id,
                    "x_m": can.x_m,
                    "y_m": can.y_m,
                    "z_m": can.z_m,
                    "state": can.state,
                    "leak": bool(can.leak and can.t_detect is not None),
                    "leak_source": bool(can.leak),
                    "leak_xyz_m": leak_xyz,
                    "pinhole_z_m": can.pinhole_z_m,
                    "pinhole_angle_deg": can.pinhole_angle_deg,
                    "peak_db": can.peak_db,
                    "t_fire": can.t_fire,
                    "late_fire": can.late_fire,
                }
            )
        active = self._active_can()
        can_count = self.control.state.can_count
        leak_count = self.control.state.leak_count
        grid = self.beamformer.grid
        u_axis = [float(x) for x in grid.u_m]
        v_axis = [float(x) for x in grid.v_m]
        peak_x = None if ac is None else 0.0
        return {
            "type": "state",
            "mode": "sim",
            "seq": self.seq,
            "t_sim_s": self.t_sim_s,
            "line_state": line,
            "belt": {
                "v_belt_m_s": v,
                "v_max_m_s": self.control.v_max_m_s(),
            },
            "budget": {
                "d_kick_m": 0.095,
                "T_available_ms": t_av * 1000.0,
                "T_need_ms": t_need * 1000.0,
                "margin_ms": (t_av - t_need) * 1000.0,
                "budget_ok": self.control.budget_ok(v),
                "policy": self.cfg.high_speed_policy,
            },
            "kpis": {
                "can_count": can_count,
                "pass_count": self.control.state.pass_count,
                "leak_count": leak_count,
                "reject_rate_pct": reject_rate_pct(can_count, leak_count),
            },
            "object": {
                "can_id": None if active is None else active.can_id,
                "status": None if active is None else active.state,
                "decision": None
                if active is None
                else ("LEAK" if active.leak and active.t_detect is not None else active.state),
                "peak_db": None if active is None else active.peak_db,
                "v_belt_m_s": v,
                "y_m": None if active is None else active.y_m,
            },
            "sensor": {
                "channels": int(self.array.m),
                "health": "ok" if self.array.m == self.cfg.n_mics else "degraded",
                "fs_hz": float(self.cfg.fs_hz),
                "f_hz": float(self.cfg.f_hz),
                "band_hz": float(self.cfg.f_hz),
                "algorithm": self.cfg.algorithm,
                "f_alias_hz": float(self.array.f_alias_hz),
                "snr_db": float(self.cfg.snr_db),
                "stream_hz": 25.0,
                "grid_n": int(self.cfg.grid_n),
            },
            "actuator": {
                "state": self.kin.actuator.state,
                "stroke_s": self.kin.actuator.stroke_s,
                "pnemOn_mm": self.kin.actuator.pnem_on_mm,
            },
            "cans": cans,
            "acoustic": {
                "f_hz": self.cfg.f_hz,
                "fs_hz": self.cfg.fs_hz,
                "M": self.array.m,
                "algorithm": self.cfg.algorithm,
                "grid_n": self.cfg.grid_n,
                "map_layout": "u_fastest",
                "f_alias_hz": self.array.f_alias_hz,
                "alias_flag": alias_flag(self.cfg.f_hz, self.array.f_alias_hz),
                "max_db": None if ac is None else ac.max_db,
                "peak_u_m": None if ac is None else ac.peak_u_m,
                "peak_v_m": None if ac is None else ac.peak_v_m,
                "peak_x_m": peak_x,
                "peak_y_m": None if ac is None else ac.peak_y_m,
                "peak_z_m": None if ac is None else ac.peak_z_m,
                "u_min_m": float(grid.u_m[0]),
                "u_max_m": float(grid.u_m[-1]),
                "v_min_m": float(grid.v_m[0]),
                "v_max_m": float(grid.v_m[-1]),
                "u_axis_m": u_axis,
                "v_axis_m": v_axis,
                "x_min_m": float(grid.v_m[0]),
                "x_max_m": float(grid.v_m[-1]),
                "y_min_m": float(grid.u_m[0]),
                "y_max_m": float(grid.u_m[-1]),
                "loc_error_mm": None if ac is None else ac.loc_error_mm,
                "margin_db": None if ac is None else (ac.max_db - self.cfg.threshold_db),
                "threshold_db": self.cfg.threshold_db,
                "beamwidth_u_m": None if ac is None else ac.beamwidth_u_m,
                "beamwidth_v_m": None if ac is None else ac.beamwidth_v_m,
                "msr_db": None if ac is None else ac.msr_db,
                "background_db": None if ac is None else ac.background_db,
                "d_min_m": self.array.d_min_m,
                "compute_s": self.last_compute_s,
                "map_db": encode_map_b64(map_db),
                "profile_u_db": encode_map_b64(np.asarray(prof_u, dtype=np.float32)),
                "profile_v_db": encode_map_b64(np.asarray(prof_v, dtype=np.float32)),
                "profile_x_db": encode_map_b64(np.asarray(prof_v, dtype=np.float32)),
                "profile_y_db": encode_map_b64(np.asarray(prof_u, dtype=np.float32)),
                "crosshair": cross,
            },
            "assets": {"mode": detect_asset_mode()},
            "system_log": self.system_log(),
            "log_seq": self.control.log_seq,
            "log_generation": self.control.log_generation,
            "spawn": {
                "continuous": bool(self.cfg.continuous_spawn),
                "leak_probability": float(self.cfg.leak_probability),
            },
            "preset": self.active_preset,
            "control": {
                "miss_count": self.control.state.miss_count,
                "late_fire": any(c.late_fire for c in self.kin.cans),
            },
            "aerosol_out": {
                "xyz_mm": list(self.cfg.aerosol_out_mm),
                "tbd": self.cfg.aerosol_out_tbd,
            },
        }

    def _active_can(self):
        cans = self.kin.cans
        if not cans:
            return None
        for can in cans:
            if can.state == "IN_WINDOW":
                return can
        for can in cans:
            if can.state in ("LEAK", "REJECTING"):
                return can
        return cans[0]

    def system_log(self, limit: int = LOG_SNAPSHOT_MAX) -> list[dict]:
        events = self.control.state.logs[-max(1, int(limit)) :]
        return [serialize_log_event(ev) for ev in events]

    def drain_logs(self, after_id: int = 0) -> list[dict]:
        out = []
        for ev in self.control.state.logs:
            if ev.id > after_id:
                out.append(serialize_log_event(ev))
        return out
