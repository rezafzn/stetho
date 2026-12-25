# AGENT.md — AI Coding Agent Guidelines

This document provides context, engineering constraints, and coding conventions for AI agents contributing to this repository.

## 1. Project Mission & Context

This repository is a **Model-Based Design (MBD)** simulation suite for **Acoustic Beamforming** and **Can Leak Detection**.

* **Current State:** Contains an interactive, zero-dependency 2D/XZ Acoustic Beamforming Simulator (`acoustic_beamforming_sim.html`) based on *Chiariotti et al. (2019)*.
* **Next Phase:** Developing a **3D Can Leak Detection System** simulation in this same codebase to validate microphone array geometry, ultrasonic propagation ($\sim 40\text{ kHz}$), and detection thresholds before hardware fabrication and edge deployment.

## 2. Repository Map

```text
.
├── acoustic_beamforming_sim.html   # Single-file 2D/XZ Sound Camera simulator (HTML/CSS/JS)
├── README.md                       # Project overview, equations, and MBD roadmap
├── AGENT.md                        # AI agent instructions (this file)
├── docs/                           # MBD planning documents
└── 3d_leak_sim/                    # Phase 1 core Python MBD engine (physics, acoustics, control, API)
```

## 3. Coding Conventions & Architecture

### Web Simulations (`acoustic_beamforming_sim.html` & Future Simulators)
* **Zero-Build / Self-Contained Preference:** Keep standalone browser simulators dependency-free (or use minimal CDN imports only when necessary, e.g., Three.js for the upcoming 3D module) so they can be opened directly in a browser without a bundler.
* **Performance & Memory:**
  * Use typed arrays (`Float32Array`, `Float64Array`, `Int32Array`) for acoustic grids, Cross-Spectral Matrices (CSM), and steering vectors.
  * Reuse buffers and offscreen canvases across frames to prevent garbage-collection stalls during interactive dragging/sliders.
  * Always scale `<canvas>` elements by `window.devicePixelRatio` for sharp rendering.
* **Reproducibility:** Use deterministic PRNGs (e.g., `mulberry32`) for random sparse arrays, sensor noise, and calibration jitter so experiments are repeatable.
* **UI/UX Standards:**
  * Maintain the dark, high-contrast engineering workstation aesthetic (`#000000` canvas, `#0a0a0a` panels, subtle borders).
  * Use `font-variant-numeric: tabular-nums` and monospace fonts (`JetBrains Mono`) for all live telemetry, coordinates, and dB readouts.
  * Keep 2D maps and 1D profile cuts pixel-aligned on shared axes.

## 4. Domain Physics & Hardware Ground Truth

When implementing or modifying acoustic models, adhere strictly to SI units and the following physical/hardware baselines:

### Acoustic Propagation & Beamforming
* **Speed of Sound:** $c = 343.0\text{ m/s}$ (at $20^\circ\text{C}$).
* **Wavelength:** $\lambda = c / f$.
* **Rayleigh Resolution Limit:** $\Delta x = 1.22 \frac{\lambda z}{D}$.
* **Spatial Aliasing Limit:** $f_{\text{alias}} = \frac{c}{2 d_{\min}}$.
* **Ultrasonic Propagation (for 3D Leak Sim):**
  $$\text{SPL}(r) = \text{SPL}(r_0) - 20 \log_{10}\left(\frac{r}{r_0}\right) - \alpha (r - r_0)$$
  At $40\text{ kHz}$ ($20^\circ\text{C}$, $50\%\text{ RH}$), use atmospheric attenuation $\alpha \approx 1.2\text{--}1.5\text{ dB/m}$.
* **Algorithms:**
  * Frequency-domain Delay-and-Sum (**DAS**) using the Cross-Spectral Matrix (CSM).
  * Diagonal Removal (**DR**) to suppress uncorrelated white sensor noise.
  * Iterative deconvolution (**CLEAN** / **CLEAN-SC**) for sidelobe suppression.

### Target Hardware Reference (for MBD Alignment)
When modeling array constraints for the 3D can leak detection system, align with the target hardware stack:
* **Microphones:** Knowles `SPH0641LU4H-1` ultrasonic MEMS (PDM output, ultrasonic mode $3.072\text{--}4.8\text{ MHz}$ PDM clock, flat/usable ultrasonic response up to $\sim 80\text{ kHz}$).
* **Array Scale:** 16-channel prototype up to 64-channel reference (Underbrink spiral or optimized sparse layouts).
* **Front-End / Edge Compute:** FPGA front-end (Intel/Altera Cyclone IV E `EP4CE10`) decimating PDM to $96\text{ kS/s}$ PCM (satisfying Nyquist for $40\text{ kHz}$ leaks) + Orange Pi 5 edge compute for multi-modal fusion (acoustic + gas + visual/thermal).

## 5. Model-Based Design (MBD) Guidelines

1. **Traceability to Metrics:** Every new simulation control or 3D feature must expose quantitative engineering telemetry (e.g., $-3\text{ dB}$ beamwidth, MSR, $f_{\text{alias}}$, SNR, localization error in mm, or detection margin in dB).
2. **Validation Before Complexity:** Verify simple analytical cases first (e.g., single point source PSF, Rayleigh two-source separation, inverse-square attenuation) before adding reflections, conveyor motion, or multi-modal noise.
3. **Documentation Sync:** Whenever a new simulation module, preset, or major algorithm is added, update `README.md` (and this `AGENT.md` if architectural rules change).

## 6. Verification Checklist for Agents

Before finishing any code change:
- [ ] Verify no syntax or runtime errors in browser console.
- [ ] Confirm all sliders, toggles, and presets update both visuals and numeric telemetry consistently.
- [ ] Check edge cases: minimum/maximum microphone count $M$, frequency above $f_{\text{alias}}$, zero calibration error, and window resizing.
- [ ] Ensure units ($\text{m}$, $\text{cm}$, $\text{mm}$, $\text{Hz}$, $\text{kHz}$, $\text{dB}$) are explicitly labeled and mathematically consistent.