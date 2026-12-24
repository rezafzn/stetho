# PRD — Stetho 3D Can Leak Detection Simulation & Concept Demo

| Field | Value |
|---|---|
| Document | `docs/PRD.md` |
| Product | Stetho MBD simulation and concept demo |
| Status | Planning baseline (documentation only; no application code in this change) |
| CAD source | `simulation_3dsetup.FCStd` (FreeCAD 1.1, Z-up, millimetres) |
| Related specs | `SCENE_SPEC.md`, `ACOUSTIC_MODEL.md`, `CONTROL_ARCHITECTURE.md`, `UI_AND_APP_SPEC.md`, `VERIFICATION_PLAN.md` |

## 1. Purpose

Stetho is an automated ultrasonic gas-leak inspection system for an **aerosol can production line**. It replaces manual leak inspection with conveyor-line acoustic detection and a pneumatic reject kicker.

This repository will implement a **Model-Based Design (MBD) simulation and concept demo** of that system. The demo must run smoothly and cheaply on a range of devices, including a lightweight desktop wrapper and a normal web browser. The simulation exists to validate geometry, ultrasonic leak physics, beamforming, detection thresholds, and reject timing **before** microphone-array fabrication, FPGA bring-up, and Orange Pi 5 edge deployment.

The existing module `acoustic_beamforming_sim.html` remains the analytical 2D/XZ sound-camera reference. The 3D line simulation is a new module that must stay consistent with that physics baseline and with `AGENT.md`.

## 2. Problem and use case

On an aerosol filling line, a leaking can must be:

1. Detected while it is in the acoustic inspection window in front of the microphone array.
2. Classified as pass or leak against a quantitative threshold.
3. Rejected by a pneumatic kicker before it leaves the kick station.

The CAD assembly already encodes the hard geometry of that loop:

- Conveyor travel is along world **Y**, from `Aerosol_in` toward the exit.
- The SonicCam-64 array sits at **Y = 100 mm** and faces the belt centreline.
- The kick station is at **Y = 5 mm** (`Aerosol_kicked`).
- Travel from the array centre to the kick station is only **95 mm**.

At a belt speed of **0.5 m/s** that distance is **190 ms**. At **1.0 m/s** it is **95 ms**. The control design, latency budget, and verification plan are driven by this window. See `CONTROL_ARCHITECTURE.md`.

## 3. Goals

| ID | Goal |
|---|---|
| G1 | Provide a deterministic 3D simulation of the CAD line: belt, cans, array, and pneumatic reject. |
| G2 | Model ~40 kHz pinhole-leak radiation, array reception, CSM beamforming, and industrial background noise. |
| G3 | Close the loop: inspection window → threshold → belt-speed transport delay → pneumatic reject. |
| G4 | Present a two-tab operator demo: 3D scene and environment controls, plus the Stetho detection UI. |
| G5 | Keep the detection UI portable so the same frontend can later connect to the Orange Pi 5 edge pipeline with no UI rewrite. |
| G6 | Expose quantitative telemetry and analytical baselines so every demo claim can be checked. |

## 4. Non-goals (this phase)

- Physical microphone, FPGA, or Orange Pi firmware.
- Multi-modal fusion (gas, visual, thermal) beyond a documented future interface.
- Photorealistic CFD of the leak jet. The acoustic model is a validated engineering approximation, not a full aeroacoustic solver.
- Production MES integration, user accounts, or cloud hosting of the line controller.
- Writing application code in this planning change.

## 5. Users and demo scenarios

| Actor | Need |
|---|---|
| Controls / acoustics engineer | Change belt speed, leak level, SNR, and threshold; read localization error, detection margin, and reject timing. |
| Concept-demo viewer | See cans move, a leak light up on the heatmap, and the kicker reject the leaking can. |
| Edge-software engineer | Consume the same WebSocket contract that the future Orange Pi pipeline will emit. |

Primary demo scenarios are specified in `VERIFICATION_PLAN.md`: all-pass line, single leaking can, leak below threshold, belt-speed change, and latency-budget failure at high belt speed.

## 6. Locked software stack

| Layer | Choice | Rationale |
|---|---|---|
| Desktop wrapper | `pywebview` (native OS webview) | Low RAM, cross-platform, with a regular browser fallback |
| Backend | Python: FastAPI + NumPy + WebSockets | Owns the deterministic simulation clock, kinematics, CSM engine, and control state machine |
| Stream rate | ~20–30 Hz state updates | Smooth demo motion without saturating low-end devices |
| Frontend | Two-tab web shell | Tab 1: Three.js 3D sim. Tab 2: Stetho detection UI |
| 3D assets | Lightweight `.glb` exported from `simulation_3dsetup.FCStd`, with a parametric fallback | CAD fidelity when export succeeds; demo still runs if meshes are missing |
| Detection viewport | Typed-array HTML5 `<canvas>` heatmap and synchronized 1D X/Y profile cuts, reused from `acoustic_beamforming_sim.html` | Same dark workstation aesthetic and pixel-aligned profiles |

The backend is the single source of truth. The frontend renders state; it does not integrate the physics clock.

## 7. System context

```text
Aerosol cans on belt
        |
        v
SonicCam-64 mic array  --->  CSM beamforming  --->  leak decision
        ^                                              |
        |                                              v
 inspection window                          transport delay @ belt speed
                                                       |
                                                       v
                                            pneumatic reject kicker
```

Target hardware alignment (simulation must remain compatible with these constraints; it does not emulate every register):

| Item | Baseline |
|---|---|
| Microphones | Knowles `SPH0641LU4H-1` ultrasonic MEMS. PDM. Ultrasonic response up to ~80 kHz. Boot in standard mode (1.024–2.475 MHz) before switching to 3.072 MHz with 48–52% duty cycle. |
| Array / front-end | SonicCam-64: `EP4CE10E22I7N` Cyclone IV E (10,320 LE) + RP2040 loader + `FT232HL` USB 2.0 HS. Decimates PDM to 96 kS/s PCM. |
| Edge compute | Orange Pi 5 (RK3588) |
| Demo compute | Laptop / desktop CPU. Beamforming grid and update rate must degrade gracefully. |

## 8. Functional requirements

### 8.1 Scene and kinematics

| ID | Requirement |
|---|---|
| FR-S1 | Load the CAD assembly transforms in `SCENE_SPEC.md`, converting millimetres to SI metres. |
| FR-S2 | Move cans along the belt at a configurable speed. Default demo speed: **0.50 m/s**. |
| FR-S3 | Animate the pneumatic stroke from retracted to **75 mm** along world **+X** at the kick station. |
| FR-S4 | Show `Aerosol_out` at the documented default pose and flag the pose as unconfirmed until the CAD file is updated. |
| FR-S5 | If `.glb` assets are absent, render parametric stand-in meshes with the same transforms and bounding sizes. |

### 8.2 Acoustics and detection

| ID | Requirement |
|---|---|
| FR-A1 | Model a pinhole leak as a ~40 kHz source on a can, with spherical spreading and atmospheric attenuation. |
| FR-A2 | Use the 64 CAD microphone coordinates of the SonicCam-64 baffle, transformed into the world frame. |
| FR-A3 | Form a Cross-Spectral Matrix and run frequency-domain DAS, with Diagonal Removal as the default can-leak algorithm. CLEAN remains available. |
| FR-A4 | Publish a 2D acoustic map, peak level in dB, and synchronized 1D profile cuts. |
| FR-A5 | Include configurable industrial background noise and uncorrelated sensor noise. |
| FR-A6 | Report localization error in millimetres, detection margin in dB, −3 dB beamwidth, and MSR. |

### 8.3 Control

| ID | Requirement |
|---|---|
| FR-C1 | Open an inspection window while a can occupies the array field of view. |
| FR-C2 | Declare leak when the in-window peak exceeds the configured threshold and spatial gate. |
| FR-C3 | Compensate belt-speed transport delay so the kicker fires when the leaking can reaches **Y = 5 mm**. |
| FR-C4 | Enforce and display the latency budget against the 95 mm array-to-kick distance. |
| FR-C5 | Count cans, passes, and leaks. A rejected can increments leak count and does not increment pass count. |

### 8.4 Application and UI

| ID | Requirement |
|---|---|
| FR-U1 | Serve the two-tab web shell from FastAPI and wrap it in `pywebview`, with browser fallback. |
| FR-U2 | Tab 1 renders the live 3D line, heatmap/beam overlay, and environment / leak / belt controls. |
| FR-U3 | Tab 2 matches the Stetho detection mockup: sidebar KPIs, acoustic viewport, colour bar, profile cuts, and system log. |
| FR-U4 | Use the JSON / WebSocket contract in `UI_AND_APP_SPEC.md`. The same contract is the future Orange Pi interface. |
| FR-U5 | Keep the dark engineering aesthetic of `acoustic_beamforming_sim.html` (`#000000` canvas, `#0a0a0a` panels, tabular monospace telemetry). |

## 9. Performance and device requirements

| ID | Requirement |
|---|---|
| PR-1 | Default acoustic map update and state stream: **25 Hz** (allowed band 20–30 Hz). |
| PR-2 | Default scan grid no larger than **65 × 65** on the inspection plane; a low-power preset may drop to **41 × 41**. |
| PR-3 | Reuse typed-array buffers; no per-frame allocation of the CSM or map in the steady state. |
| PR-4 | Demo must remain interactive on a machine without a discrete GPU. Three.js uses lightweight meshes and simple materials. |
| PR-5 | Simulation clock is deterministic for a given seed, belt speed, and scenario script. |

## 10. Quantitative acceptance (summary)

Full methods and pass/fail rules are in `VERIFICATION_PLAN.md`. Headline gates:

| Metric | Gate |
|---|---|
| CAD transform residual | ≤ 0.1 mm and ≤ 0.1° versus `Document.xml` placements |
| Array-to-kick distance | 95.0 mm ± 0.1 mm |
| Inverse-square / attenuation check | within 0.2 dB of the analytical SPL law at the array centre |
| Single-source localization, nominal SNR | error ≤ 15 mm on the inspection plane |
| Reject timing at 0.50 m/s | kicker contact within ±10 ms of the can reaching Y = 5 mm, when the latency budget closes |
| Latency budget at 0.50 m/s | modelled end-to-end delay < 190 ms with ≥ 20 ms margin |
| Latency budget at 1.00 m/s | demo must either slow the belt, fire predictively, or declare the budget open; it must not silently miss the kick |
| UI stream | state messages at 20–30 Hz; Tab 2 KPIs match backend counters |

## 11. Constraints and open items

| ID | Item | Disposition |
|---|---|---|
| C1 | `Aerosol_out` is visible in the local FreeCAD screenshot and is **not** a saved body in the pushed `.FCStd`. | Default pose `(0, −430, 67)` mm. **[TBD: confirm exact Y from updated simulation_3dsetup.FCStd]** |
| C2 | CAD microphone spacing `d_min = 13.287 mm` gives `f_alias ≈ 12.91 kHz`, below the 40 kHz leak band. | Document grating-lobe risk; do not hide it. Sparse-array behaviour is a verification item. |
| C3 | Existing 2D can-leak preset uses stand-off `z = 0.50 m`. CAD stand-off is **0.335 m**. | 3D simulation uses CAD stand-off. The 2D preset remains a separate analytical case. |
| C4 | Pneumatic valve and stroke times are not measured in CAD. | Latency budget uses named configurable delays with design-target defaults, marked for measurement. |
| C5 | SPH0641LU4H-1 clocking sequence is a hardware bring-up constraint. | Simulation assumes 96 kS/s PCM after the front-end; it does not model PDM boot. |

## 12. Document map

| Document | Contents |
|---|---|
| `docs/PRD.md` | This product baseline |
| `docs/SCENE_SPEC.md` | Geometry, transforms, asset pipeline, conveyor and actuator kinematics |
| `docs/ACOUSTIC_MODEL.md` | Leak physics, array model, CSM pipeline, noise |
| `docs/CONTROL_ARCHITECTURE.md` | State machine, thresholds, transport delay, reject actuation, latency budget |
| `docs/UI_AND_APP_SPEC.md` | pywebview shell, both tabs, FastAPI / WebSocket contract |
| `docs/VERIFICATION_PLAN.md` | Metrics, analytical baselines, closed-loop scenarios, build milestones |

## 13. Traceability rule

Every later simulation control or 3D feature must expose quantitative telemetry and map to a requirement ID in this PRD or to a metric in `VERIFICATION_PLAN.md`. Analytical cases are verified before reflections, multi-can interference, or extra noise models are added.
