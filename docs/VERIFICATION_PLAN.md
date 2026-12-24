# Verification Plan — Stetho MBD Simulation

| Field | Value |
|---|---|
| Document | `docs/VERIFICATION_PLAN.md` |
| Method | Analytical baselines first, then closed-loop line scenarios |
| Pass rule | A milestone is done only when its metrics meet the gates below |
| Related | `PRD.md`, `SCENE_SPEC.md`, `ACOUSTIC_MODEL.md`, `CONTROL_ARCHITECTURE.md`, `UI_AND_APP_SPEC.md` |

Units are SI in the engine and millimetres / milliseconds / dB in the report. Every reported number names its unit.

## 1. Quantitative metrics

| ID | Metric | Definition | Gate |
|---|---|---|---|
| M1 | Transform residual | Loaded node pose versus `SCENE_SPEC.md` | ≤ 0.1 mm and ≤ 0.1° |
| M2 | Kick distance | `Y_array − Y_kick` | 95.0 mm ± 0.1 mm |
| M3 | Mic count | Ports used by the engine | 64 |
| M4 | `d_min` | Minimum CAD port spacing | 13.287 mm ± 0.01 mm |
| M5 | `f_alias` | `c / (2 d_min)` | 12.91 kHz ± 0.05 kHz |
| M6 | Rayleigh width | `1.22 λ z / D` at CAD pose | 23.6 mm ± 0.3 mm |
| M7 | SPL law | Received level versus spreading + attenuation | ≤ 0.2 dB |
| M8 | Localization error | Distance from map peak to known source on the inspection plane | ≤ 15 mm at SNR 20 dB, stationary source |
| M9 | Detection margin | `peak_db − threshold_db` for the nominal leak | ≥ 6 dB |
| M10 | False leak | Pass can declared leak | 0 in the all-pass scenario |
| M11 | Reject timing error | Contact time versus can arrival at `Y = 5 mm` | ≤ 10 ms at 0.50 m/s when budget closes |
| M12 | Budget margin | `T_available − T_need` | ≥ 20 ms at 0.50 m/s with default delays |
| M13 | Stream rate | State messages per wall-clock second while running | 20–30 Hz |
| M14 | Counter agreement | Tab 2 KPIs versus backend counters | exact match |
| M15 | Determinism | Two runs, same seed and script | identical decisions and fire times |

`f_alias` below 40 kHz is an expected measured result, not a failed gate. The gate is that the software reports the CAD value and raises `alias_flag`.

## 2. Analytical baselines

Run these before conveyor motion, reject logic, or extra noise models.

### A1 — Free-field SPL

One source, one microphone, `α = 0`, ranges 0.10 m and 0.335 m.

Expected:

```text
SPL(0.335) = SPL(0.10) - 20*log10(0.335/0.10)
```

Pass: M7.

### A2 — Atmospheric attenuation

Same geometry, `α = 1.3 dB/m`.

Expected extra loss: `1.3 * (0.335 − 0.10) = 0.306 dB`.

Pass: within 0.05 dB of that increment, and M7 still holds.

### A3 — Stationary PSF

Source on the inspection plane at the array station, SNR 40 dB, DAS+DR, 65 × 65 grid.

Pass: peak within one grid cell of the source; −3 dB width reported; MSR reported.

### A4 — Nominal SNR localization

Same source, SNR 20 dB, seed 20190422.

Pass: M8.

### A5 — Alias telemetry

CAD array, `f = 40 kHz`.

Pass: M4, M5, and `alias_flag = true`.

### A6 — 2D reference cross-check

The existing can-leak preset (`40 kHz`, `D = 0.15 m`, `z = 0.50 m`, DAS+DR) remains the sound-camera reference. The 3D engine, pointed at an equivalent planar stand-off case, must use the same CSM / DAS / DR equations. This is an equation check, not a requirement that CAD stand-off equal 0.50 m.

## 3. Scene and kinematic checks

### K1 — CAD pose load

Load manifest or fallback poses.

Pass: M1 for belt, both saved cans, array, pneumatic `Part`, and rod at `s = 0` and `s = 1`.

### K2 — Array facing

Transform local `−W`.

Pass: world direction `(−1, 0, 0)` within 0.1°.

### K3 — Rod stroke

Command `s` from 0 to 1.

Pass: rod origin world X moves from −40 mm to +35 mm, delta +75 mm ± 0.1 mm.

### K4 — Belt travel

One can, `v_belt = 0.50 m/s`, start `Y = 430 mm`.

Pass: after 0.660 s, `Y = 100 mm ± 1 mm`. After a further 0.190 s, `Y = 5 mm ± 1 mm`.

### K5 — Exit pose flag

Pass: `Aerosol_out` is instantiated at `(0, −430, 67)` mm and the UI or log shows the TBD confirmation flag until CAD contains that body.

## 4. Closed-loop scenarios

Each scenario uses seed 20190422, default delays, DAS+DR, threshold 70 dB, and `N_confirm = 2`, unless the scenario says otherwise.

### S1 — All pass

Five cans, no leaks, `v_belt = 0.50 m/s`.

Pass: `can_count = 5`, `pass_count = 5`, `leak_count = 0`, rod never leaves `RETRACTED`, M10, M14.

### S2 — Single nominal leak

Five cans, can 3 leaking at 86 dB SPL at 0.10 m, `v_belt = 0.50 m/s`.

Pass: can 3 confirmed leak, cans 1/2/4/5 pass, `leak_count = 1`, `pass_count = 4`, M9, M11, M12, rod contacts can 3 at the kick station.

### S3 — Leak below threshold

Same as S2, leak SPL reduced until in-window peak stays below 70 dB.

Pass: no reject, `leak_count = 0`. The report records the peak that failed the threshold.

### S4 — Speed change before detect

Start at 0.25 m/s, change to 0.50 m/s before the leaking can enters the window.

Pass: fire schedule uses 0.50 m/s; M11 still holds.

### S5 — Speed change after detect

Leak confirmed at 0.50 m/s, then speed set to 0.40 m/s before fire.

Pass: `t_fire` is recomputed; contact still meets a 15 ms gate at the new speed; log contains the recompute.

### S6 — Budget open at 1.00 m/s

Request 1.00 m/s with default delays.

Pass: `T_available = 95 ms`, `budget_ok = false`, line shows `BUDGET_OPEN`. With default policy `slow_belt`, commanded speed is clamped to live `v_max` and the leak is still rejected. The report records `v_max`.

### S7 — Allow-miss proof

Policy `allow_miss`, `v_belt = 1.00 m/s`, nominal leak.

Pass: the run is allowed to miss, `miss_count` increments if contact fails, and the log states the budget shortfall. This scenario proves the 95 ms constraint is visible. It is not a demo success path.

### S8 — Reset

After S2, issue reset.

Pass: counters zero, rod retracted, tracks cleared, clock at zero or a documented reset epoch.

### S9 — Determinism

Run S2 twice.

Pass: M15.

### S10 — Browser and wrapper

Open the shell in `pywebview` if the desktop environment allows it, and in a normal browser.

Pass: both tabs load, stream connects, S2 can be observed. If `pywebview` cannot start in the build environment, browser fallback is mandatory and the wrapper gap is recorded.

## 5. Latency budget worksheet

Default numbers from `CONTROL_ARCHITECTURE.md`:

| Term | ms |
|---|---:|
| `T_frame` | 21.3 |
| `T_bf` | 15.0 |
| `T_decide` | 2.0 |
| `T_valve` | 15.0 |
| `T_stroke_contact` | 51.0 |
| `T_margin` | 20.0 |
| **`T_need`** | **124.3** |

| Speed | `T_available` | Result |
|---:|---:|---|
| 0.50 m/s | 190 ms | closes, margin 65.7 ms |
| 1.00 m/s | 95 ms | open, shortfall 29.3 ms |

When measured `T_valve` or `T_stroke` replace the defaults, recompute this worksheet and M12 before declaring the demo timing closed. Until then the defaults are design targets, marked TBD for measurement.

## 6. UI verification

| Check | Pass condition |
|---|---|
| Tab 1 | Cans move in −Y, rod strokes in +X, overlay follows the latest map |
| Tab 2 layout | Sidebar KPIs, centre heatmap, colour bar, both profile cuts, system log |
| Profiles | Crosshair click changes both cuts; cuts stay aligned with the map |
| Log format | `DD/MM/YYYY(HH:MM): ...` |
| KPI colours | Pass green, leak red |
| Fallback | Missing `.glb` still yields a runnable parametric scene |
| Edge contract | Tab 2 runs from a recorded `state` message with `mode = "edge"` and null simulation-only fields |

UI checks are behavioural. A single screenshot is not sufficient.

## 7. Phased build milestones

No milestone includes work from a later phase until its own gates pass.

| Phase | Build | Exit gates |
|---|---|---|
| P0 | This planning suite | Documents internally consistent; CAD numbers match `Document.xml` |
| P1 | Scene loader, parametric fallback, belt and rod kinematics, static Three.js view | M1, M2, K1–K5 |
| P2 | Stationary acoustic engine, CSM, DAS+DR, map and profiles | A1–A6, M3–M8 |
| P3 | Moving source, inspection window, threshold, counters | S1, S3, M9, M10 |
| P4 | Transport-delay reject, latency budget, high-speed policy | S2, S4–S8, M11, M12 |
| P5 | Two-tab shell, WebSocket contract, pywebview plus browser fallback | S10, M13, M14, UI checks |
| P6 | Determinism, low-power grid, demo hardening | S9, M15, 41 × 41 fallback still meets M8 within 20 mm |

P0 is the current change. Later phases add application code; they do not start in this pull request.

## 8. Report contents

Each verification run records:

- git revision
- seed, speed, threshold, algorithm, grid
- measured M1–M15 values
- scenario pass/fail
- budget worksheet inputs
- asset mode (`glb` or `parametric`)
- open TBD items: `Aerosol_out` Y, valve time, stroke time

A failed gate stops the milestone. The failure is reported with the measured value and the gate, then fixed or explicitly waived in the PR that owns that milestone.

## 9. Open verification items

| Item | Why it is open |
|---|---|
| `Aerosol_out` exact Y | Body absent from the pushed `.FCStd` |
| `T_valve`, `T_stroke` | Not present in CAD; defaults are design targets |
| Hardware channel map | Simulation channel order is the CAD port sort until a SonicCam-64 map is published |
| Measured leak SPL | 86 dB at 0.10 m is a demo nominal, chosen to match the mockup peak readout |
| Edge null-field behaviour | Verified with recorded messages until the Orange Pi service exists |
