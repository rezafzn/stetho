"""Conveyor, can lifecycle, and pneumatic actuator kinematics."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np

from leak_sim.config import SimConfig
from leak_sim.constants import (
    BELT_HALF_WIDTH_M,
    CAN_AXIS_Z_M,
    CAN_RADIUS_M,
    Y_SPAWN_M,
)
from leak_sim.coords import leak_normal_world, leak_world_m, pnem_on_mm, rod_origin_world_m


CAN_SPAWNED = "SPAWNED"
CAN_IN_WINDOW = "IN_WINDOW"
CAN_PASS = "PASS"
CAN_LEAK = "LEAK"
CAN_REJECTING = "REJECTING"
CAN_REJECTED = "REJECTED"
CAN_EXITED = "EXITED"
CAN_MISS = "MISS"

ACT_RETRACTED = "RETRACTED"
ACT_EXTENDING = "EXTENDING"
ACT_EXTENDED = "EXTENDED"
ACT_RETRACTING = "RETRACTING"


@dataclass
class Can:
    can_id: int
    x_m: float = 0.0
    y_m: float = Y_SPAWN_M
    z_m: float = CAN_AXIS_Z_M
    state: str = CAN_SPAWNED
    leak: bool = False
    leak_spl_db: float | None = None
    peak_db: float | None = None
    t_detect: float | None = None
    t_fire: float | None = None
    y_detect_m: float | None = None
    confirm_count: int = 0
    last_peak_y_m: float | None = None
    entered_window: bool = False
    fired: bool = False
    late_fire: bool = False
    passed_kick: bool = False
    vx_m_s: float = 0.0
    pinhole_z_m: float = CAN_AXIS_Z_M
    pinhole_angle_deg: float = 0.0

    def leak_position_m(self) -> np.ndarray:
        return leak_world_m(self.x_m, self.y_m, self.pinhole_z_m, self.pinhole_angle_deg)

    def leak_normal(self) -> np.ndarray:
        return leak_normal_world(self.pinhole_angle_deg)


@dataclass
class Actuator:
    state: str = ACT_RETRACTED
    stroke_s: float = 0.0
    t_fire: float | None = None
    t_motion_start: float | None = None
    t_extended: float | None = None
    t_retract: float | None = None
    target_can_id: int | None = None
    contact: bool = False
    contact_t: float | None = None
    contact_y_m: float | None = None

    @property
    def pnem_on_mm(self) -> float:
        return pnem_on_mm(self.stroke_s)

    @property
    def rod_origin_m(self) -> np.ndarray:
        return rod_origin_world_m(self.stroke_s)

    def busy(self) -> bool:
        return self.state != ACT_RETRACTED


@dataclass
class LineKinematics:
    cfg: SimConfig
    cans: list[Can] = field(default_factory=list)
    actuator: Actuator = field(default_factory=Actuator)
    next_can_id: int = 1
    spawned: int = 0
    last_spawn_y: float | None = None
    rng: object | None = None

    def reset(self) -> None:
        self.cans.clear()
        self.actuator = Actuator()
        self.next_can_id = 1
        self.spawned = 0
        self.last_spawn_y = None

    def _roll_leak(self, can_id: int) -> bool:
        if can_id in self.cfg.leak_can_ids:
            return True
        if self.cfg.leak_probability <= 0.0 or self.rng is None:
            return False
        draw = self.rng.uniform(0.0, 1.0)
        value = float(draw if not hasattr(draw, "__len__") else draw[0])
        return value < self.cfg.leak_probability

    def spawn_can(self, leak: bool = False, spl_db: float | None = None) -> Can:
        can = Can(
            can_id=self.next_can_id,
            y_m=Y_SPAWN_M,
            leak=leak,
            leak_spl_db=spl_db if leak else None,
            pinhole_z_m=self.cfg.pinhole_z_m,
            pinhole_angle_deg=self.cfg.pinhole_angle_deg,
        )
        self.next_can_id += 1
        self.spawned += 1
        self.cans.append(can)
        self.last_spawn_y = can.y_m
        return can

    def maybe_spawn(self) -> Can | None:
        cfg = self.cfg
        if cfg.max_cans is not None and self.spawned >= cfg.max_cans:
            return None
        if not cfg.continuous_spawn and cfg.max_cans is None:
            return None
        if self.last_spawn_y is None:
            leak = self._roll_leak(1)
            return self.spawn_can(leak=leak, spl_db=cfg.leak_spl_db if leak else None)
        # Spawn when the newest can has travelled one pitch toward −Y.
        newest = max(self.cans, key=lambda c: c.can_id) if self.cans else None
        if newest is None:
            leak = self._roll_leak(self.next_can_id)
            return self.spawn_can(leak=leak, spl_db=cfg.leak_spl_db if leak else None)
        if newest.y_m <= Y_SPAWN_M - cfg.can_pitch_m:
            cid = self.next_can_id
            leak = self._roll_leak(cid)
            return self.spawn_can(leak=leak, spl_db=cfg.leak_spl_db if leak else None)
        return None

    def integrate(self, dt: float, t_sim: float) -> None:
        v = self.cfg.v_belt_m_s
        for can in self.cans:
            if can.state in (CAN_REJECTED, CAN_MISS) or can.x_m > 1e-6:
                # Off-belt reject trajectory: continue +X and a short −Y drift.
                can.x_m += max(can.vx_m_s, 0.4) * dt
                can.y_m -= 0.15 * v * dt
            elif can.state != CAN_EXITED:
                can.y_m -= v * dt
                can.x_m = 0.0
        self._integrate_actuator(dt, t_sim)
        self._apply_contact(t_sim)
        self._despawn()

    def _integrate_actuator(self, dt: float, t_sim: float) -> None:
        act = self.actuator
        cfg = self.cfg
        if act.state == ACT_RETRACTED:
            act.stroke_s = 0.0
            return
        if act.state == ACT_EXTENDING:
            assert act.t_motion_start is not None
            act.stroke_s = float(np.clip((t_sim - act.t_motion_start) / cfg.t_stroke_s, 0.0, 1.0))
            if act.stroke_s >= 1.0:
                act.state = ACT_EXTENDED
                act.t_extended = t_sim
        elif act.state == ACT_EXTENDED:
            act.stroke_s = 1.0
            if act.t_extended is not None and (t_sim - act.t_extended) >= cfg.t_hold_s:
                act.state = ACT_RETRACTING
                act.t_retract = t_sim
        elif act.state == ACT_RETRACTING:
            assert act.t_retract is not None
            act.stroke_s = float(np.clip(1.0 - (t_sim - act.t_retract) / cfg.t_retract_s, 0.0, 1.0))
            if act.stroke_s <= 0.0:
                act.state = ACT_RETRACTED
                act.stroke_s = 0.0
                act.target_can_id = None
                act.contact = False

    def command_fire(self, t_sim: float, can_id: int) -> None:
        act = self.actuator
        if act.busy():
            return
        act.state = ACT_EXTENDING
        act.t_fire = t_sim
        act.t_motion_start = t_sim + self.cfg.t_valve_s
        act.target_can_id = can_id
        act.contact = False
        act.contact_t = None
        act.contact_y_m = None
        act.stroke_s = 0.0

    def _apply_contact(self, t_sim: float) -> None:
        act = self.actuator
        if act.contact or act.target_can_id is None:
            return
        if act.stroke_s < self.cfg.contact_stroke:
            return
        can = self.can_by_id(act.target_can_id)
        if can is None:
            return
        if can.x_m > 1e-6:
            return
        if abs(can.y_m - 0.005) <= self.cfg.kick_gate_y_m:
            act.contact = True
            act.contact_t = t_sim
            act.contact_y_m = can.y_m
            can.state = CAN_REJECTED
            can.vx_m_s = 0.075 / max(self.cfg.t_stroke_s, 1e-3)
            can.x_m = max(can.x_m, 0.001)

    def _despawn(self) -> None:
        y_exit = self.cfg.y_exit_m
        keep: list[Can] = []
        for can in self.cans:
            off_belt = can.x_m > (BELT_HALF_WIDTH_M + CAN_RADIUS_M)
            past_exit = can.y_m < (y_exit - 0.040) and can.x_m <= 1e-6
            if off_belt or past_exit:
                can.state = CAN_EXITED
                continue
            keep.append(can)
        self.cans = keep

    def can_by_id(self, can_id: int) -> Can | None:
        for can in self.cans:
            if can.can_id == can_id:
                return can
        return None

    def inject_leak(self, can_id: int, spl_db: float) -> None:
        can = self.can_by_id(can_id)
        if can is None:
            raise ValueError(f"can_id {can_id} is not on the belt")
        can.leak = True
        can.leak_spl_db = spl_db
        can.pinhole_z_m = self.cfg.pinhole_z_m
        can.pinhole_angle_deg = self.cfg.pinhole_angle_deg

    def apply_pinhole(self) -> None:
        for can in self.cans:
            can.pinhole_z_m = self.cfg.pinhole_z_m
            can.pinhole_angle_deg = self.cfg.pinhole_angle_deg
