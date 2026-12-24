# Control Architecture — Inspection, Delay Compensation, and Reject

| Field | Value |
|---|---|
| Document | `docs/CONTROL_ARCHITECTURE.md` |
| Owner | Python backend state machine |
| Clock | Deterministic simulation time, independent of render frame rate |
| Geometry | Array station `Y = 100 mm`, kick station `Y = 5 mm`, travel **95 mm** |
| Related | `SCENE_SPEC.md`, `ACOUSTIC_MODEL.md`, `VERIFICATION_PLAN.md` |

The controller decides pass or leak for each can and fires the pneumatic kicker so a leaking can is struck at the kick station. Belt speed changes the time available. The 95 mm gap is the governing constraint.

## 1. Timing constraint

```text
d_kick = Y_array - Y_kick = 0.100 - 0.005 = 0.095 m

T_available(v) = d_kick / v_belt
```

| `v_belt` | `T_available` |
|---:|---:|
| 0.25 m/s | 380 ms |
| **0.50 m/s (default)** | **190 ms** |
| 0.75 m/s | 127 ms |
| 1.00 m/s | **95 ms** |

A leak decision is useful only if the remaining time after the decision is enough for valve delay, stroke, and margin. The state machine therefore carries an explicit latency budget and refuses to pretend that 1.00 m/s is equivalent to 0.50 m/s.

## 2. Latency budget

End-to-end delay from the acoustic frame that sees the leak to rod contact:

```text
T_e2e = T_frame + T_bf + T_decide + T_sched + T_valve + T_stroke_contact
```

| Term | Symbol | Default | Meaning |
|---|---|---:|---|
| Frame capture | `T_frame` | 21.3 ms | `N = 2048` samples at 96 kS/s. Narrowband demo path still charges this sensing delay. |
| Beamforming | `T_bf` | 15 ms | Map + peak, `ACOUSTIC_MODEL.md` §9 |
| Decision | `T_decide` | 2 ms | Threshold, gate, track update |
| Scheduler | `T_sched` | computed | Wait until the fire instant, §5 |
| Valve | `T_valve` | 15 ms | Command to motion start. **[TBD: measure]** |
| Stroke to contact | `T_stroke_contact` | 51 ms | 85% of `T_stroke = 60 ms`. **[TBD: measure]** |

Fixed actuation delay after the fire command:

```text
T_act = T_valve + T_stroke_contact = 66 ms     # default
```

Sensing and compute delay before a fire command can be issued:

```text
T_sense = T_frame + T_bf + T_decide = 38.3 ms   # default
```

Budget check at the moment a can’s inspection window closes, or earlier if the leak is already confirmed:

```text
T_need = T_sense + T_act + T_margin
T_margin default = 20 ms

budget_ok = (T_available - T_elapsed_since_array_crossing) >= T_need
            evaluated on the predicted remaining time to Y = 5 mm
```

At the default 0.50 m/s:

```text
T_available = 190 ms
T_need      = 38.3 + 66 + 20 = 124.3 ms
margin left = 65.7 ms
```

At 1.00 m/s:

```text
T_available = 95 ms
T_need      = 124.3 ms
budget_ok   = false
```

When `budget_ok` is false the controller enters `BUDGET_OPEN`, logs the shortfall, and uses the configured high-speed policy (§7). It does not silently skip the reject.

All delay terms are runtime parameters so measured valve and stroke times can replace the defaults without changing the state machine.

## 3. Per-can track

Each can on the belt has a track:

| Field | Meaning |
|---|---|
| `can_id` | Monotonic integer |
| `Y_m` | Current station |
| `state` | `SPAWNED`, `IN_WINDOW`, `PASS`, `LEAK`, `REJECTING`, `REJECTED`, `EXITED` |
| `peak_db` | Best in-window peak associated with this can |
| `t_detect` | Simulation time of leak confirmation, or null |
| `t_fire` | Scheduled fire time, or null |
| `leak` | Boolean decision |

Counters:

```text
can_count  = cans that entered the inspection window
pass_count = cans that left the kick station without a leak decision
leak_count = cans confirmed leaking
```

A rejected can increments `leak_count` and does not increment `pass_count`. Counters match Tab 2.

## 4. Inspection window

A can is inside the acoustic window when its axis is in front of the array:

```text
Y_window_enter = 0.160 m     # 60 mm before the array station, approaching from +Y
Y_window_exit  = 0.070 m     # 30 mm past the array station
in_window(can) = Y_window_exit ≤ Y_can ≤ Y_window_enter
```

Travel through the default window is 90 mm: 180 ms at 0.50 m/s, 90 ms at 1.00 m/s.

Window rules:

1. On entry, increment `can_count` and set state `IN_WINDOW`.
2. While in window, associate acoustic peaks with the can using the gate in `ACOUSTIC_MODEL.md` §8.
3. Confirm leak only after `N_confirm` consecutive in-window updates with `peak_db ≥ threshold_db` and a gated peak. Default `N_confirm = 2`.
4. On window exit with no confirmation, set state `PASS`.
5. On confirmation, set state `LEAK`, stamp `t_detect`, and schedule the reject.

Default threshold: **70 dB** peak on the inspection map, with a minimum margin of **6 dB** above the map median. Both values are Tab 1 controls. The threshold is a demo default, not a certified factory limit.

## 5. Belt-speed transport delay compensation

The kicker must contact the can at `Y = 5 mm`, not at the moment of detection.

Predicted time from a detection at station `Y_detect` to the kick station:

```text
T_transport = (Y_detect - Y_kick) / v_belt
```

Fire command time, compensating actuation delay:

```text
t_fire = t_detect + T_transport - T_act
```

If `t_fire < t_now`, the can is already inside the actuation horizon. The controller fires immediately and records `late_fire = true`.

Equivalent station form, used as a cross-check:

```text
Y_fire = Y_kick + v_belt * T_act
fire when Y_can <= Y_fire and state == LEAK and not yet fired
```

Worked default, detection at the array station `Y_detect = 0.100 m`, `v_belt = 0.50 m/s`:

```text
T_transport = 0.095 / 0.50 = 0.190 s
T_act       = 0.066 s
wait after detect = 0.190 - 0.066 = 0.124 s
Y_fire      = 0.005 + 0.50 * 0.066 = 0.038 m
```

The scheduler uses simulation time. Render hitches must not move `t_fire`.

If `v_belt` changes after `t_detect` and before fire, recompute `t_fire` from the current `Y_can` and the new speed. Log the recompute.

## 6. State machine

```text
                 spawn
                   |
                   v
               SPAWNED ----enter window----> IN_WINDOW
                                               |     |
                                    confirm leak     window exit, no leak
                                               |     |
                                               v     v
                                             LEAK   PASS ----kick station, no fire----> EXITED
                                               |
                                               | t >= t_fire
                                               v
                                           REJECTING ----stroke contact----> REJECTED --> EXITED
                                               |
                                               +----miss / gate fail----> MISS (counted as leak, logged)
```

Global line states:

| State | Meaning |
|---|---|
| `IDLE` | Belt stopped, no active tracks required |
| `RUNNING` | Clock advancing, belt moving |
| `PAUSED` | Clock frozen; tracks hold pose |
| `BUDGET_OPEN` | Current speed cannot close `T_need`; policy in §7 applies |
| `FAULT` | Asset, clock, or actuator invariant broken; belt stops |

Actuator states: `RETRACTED`, `EXTENDING`, `EXTENDED`, `RETRACTING`. Only one reject cycle runs at a time. If a second leak arrives while the rod is busy, the controller logs `reject_busy` and marks a miss if the second can passes the kick gate unstruck.

### 6.1 Tick order

Every simulation tick, default `dt = 1/25 s` for state publish, with kinematics integrated on a finer internal step of `1 ms` when the belt is running:

1. Advance simulation time.
2. Integrate belt and rod poses.
3. Spawn / despawn cans.
4. Update inspection windows.
5. If an acoustic frame is due, run beamforming and detection.
6. Update leak confirmation and schedule fires.
7. Issue fire / retract commands.
8. Update counters and latency telemetry.
9. Publish the state snapshot at 20–30 Hz.

Acoustic updates and state publishes share the 25 Hz cadence by default. The 1 ms kinematic step keeps reject timing from quantizing to the 40 ms frame.

## 7. High-speed policy

When `T_available < T_need`, Tab 1 must show `BUDGET_OPEN` and the shortfall in milliseconds. Policy, default `slow_belt`:

| Policy | Behaviour |
|---|---|
| `slow_belt` (default) | Clamp commanded demo speed to the largest speed that still closes the budget, and log the clamp. |
| `predictive_fire` | Allow leak confirmation from the first in-window frame and fire on the compensated schedule; still flag any negative margin. |
| `allow_miss` | Run at the requested speed, attempt the reject, and count misses. Used only by the verification scenario that proves the 95 ms case. |

The concept demo starts at 0.50 m/s with `slow_belt`.

Maximum speed that closes the default budget, ignoring window-entry delay:

```text
v_max = d_kick / T_need = 0.095 / 0.1243 ≈ 0.764 m/s
```

This number moves when delay parameters change. The UI displays the live `v_max`.

## 8. Pneumatic command

On fire:

```text
actuator: RETRACTED -> EXTENDING
s(t) follows SCENE_SPEC.md §7
contact if s >= 0.85 and |Y_can - 0.005| <= 0.012 and can still on belt
then hold T_hold, then RETRACTING, then RETRACTED
```

A successful contact sets `REJECTED` and starts the off-belt kinematic trajectory. Failure to contact before the can leaves the kick gate sets `MISS`.

Rod pose in the scene is always derived from `s`, never from a canned animation clip that ignores `t_fire`.

## 9. Control telemetry

Published every state tick:

| Field | Unit |
|---|---|
| `t_sim_s` | s |
| `v_belt_m_s` | m/s |
| `v_max_m_s` | m/s |
| `T_available_ms` | ms |
| `T_need_ms` | ms |
| `budget_margin_ms` | ms |
| `budget_ok` | bool |
| `line_state` | enum |
| `actuator_state` | enum |
| `stroke_s` | 0–1 |
| `can_count`, `pass_count`, `leak_count` | integer |
| active tracks: `can_id`, `Y_m`, `state`, `peak_db`, `t_fire` | mixed |
| `late_fire`, `miss_count` | mixed |

## 10. Invariants

1. `d_kick` remains 95 mm while CAD stations are unchanged.
2. Pass and leak counts never decrement except on explicit scenario reset.
3. A can receives at most one leak confirmation.
4. Fire scheduling uses `v_belt` and `T_act`, not a fixed sleep.
5. `BUDGET_OPEN` is visible whenever `T_available < T_need`.
6. Reset returns the rod to `s = 0`, clears tracks, and zeroes counters.
