"""Closed-loop inspection, latency budget, and reject scheduling."""

from __future__ import annotations

from dataclasses import dataclass, field

from leak_sim.config import SimConfig
from leak_sim.constants import (
    CAN_Z_MAX_M,
    CAN_Z_MIN_M,
    D_KICK_M,
    Y_KICK_M,
    Y_WINDOW_ENTER_M,
    Y_WINDOW_EXIT_M,
)
from leak_sim.coords import world_to_array_uv_m
from leak_sim.kinematics import (
    CAN_EXITED,
    CAN_IN_WINDOW,
    CAN_LEAK,
    CAN_MISS,
    CAN_PASS,
    CAN_REJECTED,
    CAN_REJECTING,
    CAN_SPAWNED,
    Can,
    LineKinematics,
)
from leak_sim.telemetry import LOG_RING_MAX, classify_log_category, wall_stamp


def peak_on_can_body(peak_z_m: float, gate_z_m: float = 0.0) -> bool:
    """True when a peak Z lies on the aerosol-can body, with a small localization margin."""
    margin = max(float(gate_z_m), 0.0)
    # gate_z_m remains a localization tolerance, but the association window is the
    # full CAD can height rather than a hardcoded 67 mm mid-body centre.
    loc_margin = min(margin, 0.012)
    return (CAN_Z_MIN_M - loc_margin) <= float(peak_z_m) <= (CAN_Z_MAX_M + loc_margin)


LINE_IDLE = "IDLE"
LINE_RUNNING = "RUNNING"
LINE_PAUSED = "PAUSED"
LINE_BUDGET_OPEN = "BUDGET_OPEN"
LINE_FAULT = "FAULT"


@dataclass
class LogEvent:
    id: int
    generation: int
    t_sim_s: float
    t_wall: str
    level: str
    category: str
    message: str


@dataclass
class ControlState:
    can_count: int = 0
    pass_count: int = 0
    leak_count: int = 0
    miss_count: int = 0
    line_state: str = LINE_IDLE
    requested_speed_m_s: float = 0.50
    logs: list[LogEvent] = field(default_factory=list)


class Controller:
    def __init__(self, cfg: SimConfig) -> None:
        self.cfg = cfg
        self.state = ControlState(requested_speed_m_s=cfg.v_belt_m_s)
        self.log_seq = 0
        self.log_generation = 0

    def reset(self) -> None:
        requested = self.state.requested_speed_m_s
        self.log_generation += 1
        self.state = ControlState(requested_speed_m_s=requested)
        self.log(0.0, "info", "RESET counters cleared, rod retracted")

    def clear_logs(self, t_sim: float) -> None:
        self.log_generation += 1
        self.state.logs = []
        self.log(t_sim, "info", "INFO system log cleared")

    def log(self, t_sim: float, level: str, message: str, category: str | None = None) -> None:
        self.log_seq += 1
        event = LogEvent(
            id=self.log_seq,
            generation=self.log_generation,
            t_sim_s=float(t_sim),
            t_wall=wall_stamp(),
            level=level,
            category=category or classify_log_category(message),
            message=message,
        )
        self.state.logs.append(event)
        if len(self.state.logs) > LOG_RING_MAX:
            self.state.logs = self.state.logs[-LOG_RING_MAX:]

    def t_available_s(self, v: float | None = None) -> float:
        speed = self.cfg.v_belt_m_s if v is None else v
        return D_KICK_M / max(speed, 1e-6)

    def v_max_m_s(self) -> float:
        return D_KICK_M / max(self.cfg.t_need_s, 1e-6)

    def budget_ok(self, v: float | None = None) -> bool:
        return self.t_available_s(v) + 1e-12 >= self.cfg.t_need_s

    def budget_margin_s(self, v: float | None = None) -> float:
        return self.t_available_s(v) - self.cfg.t_need_s

    def apply_speed_policy(self, requested: float, t_sim: float) -> float:
        self.state.requested_speed_m_s = requested
        if self.budget_ok(requested):
            return requested
        policy = self.cfg.high_speed_policy
        if policy == "slow_belt":
            vmax = min(requested, self.v_max_m_s())
            self.log(
                t_sim,
                "warn",
                f"BUDGET_OPEN T_available={self.t_available_s(requested)*1000:.1f} ms "
                f"T_need={self.cfg.t_need_s*1000:.1f} ms; clamp belt to {vmax:.3f} m/s",
            )
            return vmax
        self.log(
            t_sim,
            "warn",
            f"BUDGET_OPEN T_available={self.t_available_s(requested)*1000:.1f} ms "
            f"T_need={self.cfg.t_need_s*1000:.1f} ms policy={policy}",
        )
        return requested

    def line_state_for(self, running: bool, paused: bool) -> str:
        if paused:
            return LINE_PAUSED
        if not running:
            return LINE_IDLE
        if not self.budget_ok():
            return LINE_BUDGET_OPEN
        return LINE_RUNNING

    def update_windows(self, kin: LineKinematics, t_sim: float) -> None:
        for can in kin.cans:
            if can.state == CAN_SPAWNED and Y_WINDOW_EXIT_M <= can.y_m <= Y_WINDOW_ENTER_M:
                can.state = CAN_IN_WINDOW
                can.entered_window = True
                self.state.can_count += 1
                self.log(t_sim, "info", f"WINDOW enter can_id={can.can_id} Y={can.y_m*1000:.1f} mm")
            elif can.state == CAN_IN_WINDOW and can.y_m < Y_WINDOW_EXIT_M:
                can.state = CAN_PASS
                peak = "—" if can.peak_db is None else f"{can.peak_db:.1f}"
                self.log(
                    t_sim,
                    "info",
                    f"PASS can_id={can.can_id} peak={peak} dB",
                    category="PASS",
                )

    def associate_and_confirm(
        self,
        kin: LineKinematics,
        t_sim: float,
        peak_db: float,
        peak_y_m: float,
        peak_z_m: float,
        background_db: float,
        predictive: bool,
    ) -> None:
        cfg = self.cfg
        n_need = 1 if (predictive and cfg.high_speed_policy == "predictive_fire") else cfg.n_confirm
        for can in kin.cans:
            if can.state != CAN_IN_WINDOW:
                continue
            gated = (
                abs(peak_y_m - can.y_m) <= cfg.gate_y_m
                and peak_on_can_body(peak_z_m, cfg.gate_z_m)
            )
            if gated:
                can.peak_db = peak_db if can.peak_db is None else max(can.peak_db, peak_db)
            thresh = cfg.threshold_db
            if can.confirm_count > 0:
                thresh = cfg.threshold_db - cfg.hysteresis_db
            margin_ok = (peak_db - background_db) >= cfg.min_margin_db
            if gated and peak_db >= thresh and margin_ok:
                can.confirm_count += 1
                can.last_peak_y_m = peak_y_m
            else:
                if can.confirm_count > 0 and peak_db < (cfg.threshold_db - cfg.hysteresis_db):
                    can.confirm_count = 0
                    can.last_peak_y_m = None
            if can.confirm_count >= n_need and can.t_detect is None:
                can.state = CAN_LEAK
                can.leak = True
                can.t_detect = t_sim
                can.y_detect_m = can.y_m
                self.state.leak_count += 1
                self._schedule_fire(can, t_sim)
                peak_u, peak_v = world_to_array_uv_m((0.0, peak_y_m, peak_z_m))
                self.log(
                    t_sim,
                    "info",
                    (
                        f"LEAK DETECTED can_id={can.can_id} peak={peak_db:.1f} dB "
                        f"Y={can.y_m*1000:.0f} mm U={peak_u*1000:.1f} mm V={peak_v*1000:.1f} mm"
                    ),
                    category="LEAK",
                )

    def _schedule_fire(self, can: Can, t_sim: float) -> None:
        v = max(self.cfg.v_belt_m_s, 1e-6)
        y_detect = can.y_detect_m if can.y_detect_m is not None else can.y_m
        t_transport = (y_detect - Y_KICK_M) / v
        t_fire = t_sim + t_transport - self.cfg.t_act_s
        if t_fire < t_sim:
            t_fire = t_sim
            can.late_fire = True
        can.t_fire = t_fire

    def recompute_fire_on_speed_change(self, kin: LineKinematics, t_sim: float) -> None:
        v = max(self.cfg.v_belt_m_s, 1e-6)
        for can in kin.cans:
            if can.state == CAN_LEAK and not can.fired and can.t_detect is not None:
                t_transport = (can.y_m - Y_KICK_M) / v
                t_fire = t_sim + t_transport - self.cfg.t_act_s
                can.t_fire = max(t_fire, t_sim)
                can.late_fire = t_fire < t_sim
                self.log(
                    t_sim,
                    "info",
                    f"RECOMPUTE t_fire can_id={can.can_id} v={v:.3f} m/s t_fire={can.t_fire:.4f} s",
                )

    def issue_fires(self, kin: LineKinematics, t_sim: float) -> None:
        for can in kin.cans:
            if can.state != CAN_LEAK or can.fired or can.t_fire is None:
                continue
            y_fire = Y_KICK_M + self.cfg.v_belt_m_s * self.cfg.t_act_s
            due = t_sim + 1e-12 >= can.t_fire or can.y_m <= y_fire
            if not due:
                continue
            if kin.actuator.busy():
                self.log(t_sim, "warn", f"reject_busy can_id={can.can_id}")
                continue
            kin.command_fire(t_sim, can.can_id)
            can.fired = True
            can.state = CAN_REJECTING
            self.log(
                t_sim,
                "info",
                f"FIRE PNEUMATIC KICK TRIGGERED can_id={can.can_id} Y={can.y_m*1000:.1f} mm",
                category="KICK",
            )

    def update_outcomes(self, kin: LineKinematics, t_sim: float) -> None:
        for can in kin.cans:
            if can.state == CAN_REJECTED:
                continue
            if can.state == CAN_PASS and can.y_m <= Y_KICK_M and not can.passed_kick:
                can.passed_kick = True
                self.state.pass_count += 1
            if can.state in (CAN_LEAK, CAN_REJECTING) and can.y_m < (Y_KICK_M - self.cfg.kick_gate_y_m):
                if can.state != CAN_REJECTED:
                    can.state = CAN_MISS
                    self.state.miss_count += 1
                    self.log(t_sim, "warn", f"MISS can_id={can.can_id} Y={can.y_m*1000:.1f} mm")
            if can.state == CAN_REJECTING and kin.actuator.contact and kin.actuator.target_can_id == can.can_id:
                can.state = CAN_REJECTED
                self.log(
                    t_sim,
                    "info",
                    f"REJECT can_id={can.can_id} contact Y={kin.actuator.contact_y_m*1000:.1f} mm",
                )
