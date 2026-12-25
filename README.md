# Acoustic Beamforming & Leak Detection — Model-Based Design (MBD) Suite

A simulation-first codebase for designing, analyzing, and validating acoustic beamforming systems and **can leak detection** architectures. 

This repository follows a **Model-Based Design (MBD)** workflow: before committing to physical microphone array fabrication, FPGA/edge-compute deployment, or enclosure prototyping, we simulate the underlying wave physics, array geometry trade-offs, and 3D environmental acoustics to verify system requirements early.

---

## Repository Structure

```text
.
├── acoustic_beamforming_sim/       # [Active] Interactive 2D/XZ Acoustic Beamforming Simulator (open index.html)
├── simulation_3dsetup.FCStd        # FreeCAD assembly for the 3D can-leak line
├── docs/                           # MBD planning documentation for the Stetho concept demo
├── 3d_leak_sim/                    # 3D can-leak engine, two-tab shell, Tab 1 viewport
└── README.md                       # Project documentation & MBD roadmap
```

---

## Module 1: Interactive Acoustic Beamforming Simulator

**Entry point:** `acoustic_beamforming_sim/index.html` (styles in `css/`, scripts in `js/`)

A self-contained, zero-dependency HTML5/Canvas workstation that models a **Sound "Camera"** (based on the review by *Chiariotti et al., 2019*) and doubles as a Stetho SonicCam-64 microphone-array layout and verification tool. It allows you to explore how array geometry, acoustic frequency, calibration errors, and signal-processing algorithms affect noise source localization performance in real time, then export a manufacturable PCB layout.

### Quick Start
No build step or server is required. Simply open `acoustic_beamforming_sim/index.html` directly in any modern web browser (Chrome, Edge, Firefox, Safari).

### Key Capabilities

#### 1. 3D Spherical-Wave Physics Engine
* **Cross-Spectral Matrix (CSM) Formulation:** Simulates near-field spherical wave propagation from one or two point sources to each microphone, including uncorrelated white sensor noise (configurable SNR).
* **Beamforming & Deconvolution Algorithms:**
  * **DAS:** Conventional frequency-domain Delay-and-Sum beamforming.
  * **DAS + DR:** Delay-and-Sum with **Diagonal Removal** to suppress uncorrelated sensor self-noise.
  * **CLEAN:** Iterative PSF deconvolution with adjustable loop gain and iteration count to remove sidelobes and reveal weaker secondary sources.

#### 2. Sound Camera Viewport & Live Telemetry
* **Dual Views:** Switch between the **XY Front Acoustic Map** (at focus distance $z$) and the **XZ Depth Slice** to inspect near-field depth-of-field elongation.
* **Synchronized 1D Profiles:** Pixel-aligned horizontal ($X$) and vertical ($Y/Z$) cross-section plots in $\text{dB}$ with automatic $-3\text{ dB}$ beamwidth and Maximum Sidelobe Ratio (MSR) indicators.
* **Interactive Manipulation:** Drag acoustic sources directly on the 2D map, or click anywhere to reposition the crosshair profile cuts.
* **Optical Camera Analogy:** Built-in modal comparing sound camera parameters ($D, \lambda, z, \Delta x$) against an optical camera with live values.

#### 3. Array Geometry & Co-Array Inspector
* **Topologies:** SonicCam-64 CAD Vogel spiral, parametric Vogel / tapered Vogel, true Underbrink, Fermat/sunflower, square grid, circular ring, linear array, random sparse, and CSV/JSON coordinate import. `N`-mic CAD subsets use spatially balanced farthest-point sampling.
* **Design Controls:** Microphone count $M \in [8, 64]$, aperture diameter $D$, optional Hanning radial shading, Knowles `SPH0641LU4H-1` keep-out / `Ø24 mm` camera collision checks, `96 kS/s` / `48 kS/s` Nyquist guard, and one-click CSV / JSON / Acoular `micgeom.xml` / KiCad placement export.
* **Stetho default preset:** 64 CAD mics, 40 kHz, `0.3125 m` can-surface stand-off, and a `Ø45 × 166 mm` aerosol-can outline.
* **Interactive Caliper & Metrics:** Click any microphone to pin a reference and measure pairwise distances ($d_{\min}$, $d_{\max}$, mean nearest-neighbor spacing) relative to the spatial aliasing threshold $\lambda / 2$.
* **Co-Array & Baseline Histogram:** Visualize the spatial difference co-array and baseline distance distribution against $\lambda / 2$.

#### 4. Environment, Calibration & Presets
* **Perturbations:** Test sensitivity to microphone position jitter ($\sigma_{\text{pos}}$), phase mismatch ($\sigma_\phi$), source depth defocusing ($\Delta z$), and reflective wall **ghost sources**.
* **One-Click Presets:** `Stetho CAD` (default), `Can leak` (40 kHz, D = 15 cm, z = 0.50 m, M = 32 spiral, DAS + DR), `Single PSF`, `Rayleigh`, `Aliasing`, `Calibration`, `Ghost`, and `CLEAN`.

### Core Governing Equations
The simulator continuously computes and validates key acoustic imaging limits:

* **Acoustic Wavelength:**
  $$\lambda = \frac{c}{f} \quad (c = 343.0\text{ m/s})$$
* **Rayleigh Spatial Resolution Limit:**
  $$\Delta x = 1.22 \frac{\lambda z}{D}$$
* **Spatial Aliasing Limit:**
  $$f_{\text{alias}} = \frac{c}{2 d_{\min}}$$

---

## Planning Documentation

MBD planning baseline for the Stetho 3D can-leak simulation and concept demo. These documents are the implementation blueprint; application code follows in later milestones.

| Document | Contents |
|---|---|
| [docs/PRD.md](docs/PRD.md) | Product requirements, locked stack, goals, and acceptance summary |
| [docs/SCENE_SPEC.md](docs/SCENE_SPEC.md) | CAD geometry, coordinate transforms, asset pipeline, conveyor and pneumatic kinematics |
| [docs/ACOUSTIC_MODEL.md](docs/ACOUSTIC_MODEL.md) | 40 kHz leak physics, SonicCam-64 array model, CSM beamforming, and background noise |
| [docs/CONTROL_ARCHITECTURE.md](docs/CONTROL_ARCHITECTURE.md) | Inspection window, thresholding, belt-speed delay compensation, reject timing, and latency budget |
| [docs/UI_AND_APP_SPEC.md](docs/UI_AND_APP_SPEC.md) | `pywebview` two-tab shell, Stetho detection UI, and FastAPI/WebSocket contract |
| [docs/VERIFICATION_PLAN.md](docs/VERIFICATION_PLAN.md) | Quantitative metrics, analytical baselines, closed-loop scenarios, and build milestones |
| [docs/VERIFICATION_REPORT.md](docs/VERIFICATION_REPORT.md) | Measured Phase 4 sweep results, pass/fail gates, and latency-budget worksheet |

## Module 2: Stetho 3D Can Leak Simulator

**Directory:** `3d_leak_sim/`

This package is the deterministic backend for the 3D can-leak line plus the two-tab operator shell. The Python engine owns the simulation clock, CAD-aligned kinematics, 40 kHz acoustics, CSM beamforming, closed-loop reject control, and the FastAPI / WebSocket contract. FastAPI also serves the zero-build web frontend.

- **Tab 1 — Simulation:** Three.js viewport of the conveyor, cans, SonicCam-64 baffle, and pneumatic kicker, with environment controls and live telemetry.
- **Tab 2 — Detection:** Stetho operator UI with Object/Sensor sidebar, KPI cards, acoustic heatmap, colour bar, aligned 1D profile cuts, Settings, and System Log. Tab 2 consumes the documented WebSocket telemetry contract so the same frontend can later attach to a SonicCam-64 / Orange Pi 5 backend.

Physics stays FreeCAD Z-up metres. The renderer applies the tested basis change `(x, y, z)_Zup → (x, z, −y)_Yup`.

### Install

```bash
cd 3d_leak_sim
python3 -m pip install -r requirements.txt
python3 -m pip install -e .
```

### Launch the 2-tab simulator

Desktop window (`pywebview`):

```bash
python3 run_demo.py
# or
cd 3d_leak_sim
python3 -m leak_sim --host 127.0.0.1 --port 8765
```

Browser fallback (same UI at `http://127.0.0.1:8765/`):

```bash
python3 run_demo.py --browser --preset nominal
```

Headless serve (no window):

```bash
python3 run_demo.py --headless --preset high_speed
```

If `pywebview` cannot start, the launcher falls back to the system browser. If port 8765 is already in use, the launcher binds the next free port. Use `--preset` with `nominal`, `high_noise`, `subtle_leak`, or `high_speed`.

Useful endpoints:

- `GET /` — two-tab web shell
- `GET /api/health`
- `GET /api/scene`
- `GET /api/snapshot`
- `GET /api/presets` / `POST /api/preset/{preset_id}` — stakeholder demo presets
- `POST /api/command` with `{"cmd":"run"}` (also `pause`, `step`, `reset`, `spawn_can`, `set_auto_spawn`, `set_threshold`, `clear_log`)
- `GET /api/logs` — timestamped system-log ring buffer
- WebSocket `/ws/state` at 25 Hz (`state` snapshots include heatmap, profiles, KPIs, Object/Sensor status, and `system_log`)

CAD meshes: `python3 scripts/export_cad_glb.py` tessellates `simulation_3dsetup.FCStd` (FreeCAD or headless `cadquery-ocp`) into `web/assets/cad/*.glb` with `manifest.json` `"source": "freecad"`. Tab 1 loads those meshes when present and keeps the SCENE_SPEC parametric stand-ins only as a runtime fallback if a GLB fails to fetch.

### Run the verification suite

```bash
cd 3d_leak_sim
python3 -m pytest
python3 scripts/run_verification.py --out ../docs/verification_out
```

The pytest suite covers CAD transforms, inverse-square and atmospheric attenuation, DAS / DAS+DR / CLEAN, closed-loop pass/reject timing, latency-budget handling, API/WebSocket contract checks, frontend static routes, launcher CLI flags, stakeholder presets, a fast verification smoke sweep, and a CPU frame-time benchmark. The full MBD sweep writes `verification_results.json`, `verification_report.md`, and SVG charts. The committed summary is [docs/VERIFICATION_REPORT.md](docs/VERIFICATION_REPORT.md).

## Roadmap: 3D Can Leak Detection System (MBD)

To extend this codebase into a full **Model-Based Design** environment for a **Can Leak Detection System**, the next development phase will introduce a dedicated 3D simulation module.

### Planned Milestones
1. **3D Scene & Can Geometry Modeling**
   * Parametric 3D models of pressurized cans/containers (conveyor or test-rig positioning) with configurable pinhole leak locations and orientations.
2. **Ultrasonic Leak Source Physics ($\sim 40\text{ kHz}$)**
   * Modeling high-frequency ultrasonic hiss propagation, atmospheric attenuation ($\alpha$), and directional jet radiation patterns typical of pressurized leaks.
   * Background industrial noise modeling (low-frequency machinery noise vs. ultrasonic band-pass filtering).
3. **3D Volumetric Beamforming & Array Validation**
   * Extending the 2D planar scan to 3D volumetric/surface mapping directly onto the can mesh.
   * Evaluating candidate MEMS microphone array geometries (e.g., 16- to 64-channel ultrasonic spirals) for optimal spatial resolution, sidelobe suppression, and minimum detection distance.
4. **Hardware-in-the-Loop (HIL) & Requirement Verification**
   * Exporting validated array coordinates, steering vectors, and SNR/detection thresholds to guide downstream FPGA/edge-compute implementation and physical prototype testing.

---

## References
* P. Chiariotti, M. Martarelli, and P. Castellini, *"Acoustic beamforming for noise source localization – Reviews, methodology and applications,"* Mechanical Systems and Signal Processing, vol. 120, pp. 422–448, 2019.