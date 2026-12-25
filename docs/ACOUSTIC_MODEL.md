# Acoustic Model — Ultrasonic Leak, Array, and CSM Beamforming

| Field | Value |
|---|---|
| Document | `docs/ACOUSTIC_MODEL.md` |
| Band | ~40 kHz pinhole leak |
| Array | SonicCam-64, 64 CAD ports |
| Engine owner | Python backend (NumPy), deterministic clock |
| Reference implementation | `acoustic_beamforming_sim.html` (2D/XZ CSM, DAS, DR, CLEAN) |
| Geometry | `docs/SCENE_SPEC.md` |

SI units in the engine: metres, seconds, hertz, pascals. UI may display millimetres and dB. Speed of sound and attenuation follow `AGENT.md`.

## 1. Constants

| Symbol | Value | Source |
|---|---|---|
| `c` | 343.0 m/s | `AGENT.md`, 20 °C |
| `f0` | 40 000 Hz | can-leak design band |
| `λ = c / f0` | 8.575 mm | derived |
| `λ/2` | 4.288 mm | derived |
| `fs` | 96 000 S/s | SonicCam-64 PCM after PDM decimation |
| Nyquist | 48 000 Hz | derived; covers 40 kHz |
| `α` | 1.3 dB/m default | `AGENT.md` range 1.2–1.5 dB/m at 40 kHz, 20 °C, 50% RH |
| Reference pressure | 20 µPa | SPL convention |
| CAD stand-off | 0.335 m | array X = 335 mm to belt centreline X = 0 |
| Scan-plane stand-off | 0.3125 m | array X = 335 mm to can surface X = +22.5 mm |
| Aperture `D` | 0.1486 m | `2 * r_max` of the 64 CAD ports |
| `d_min` | 13.287 mm | CAD port spacing |

The existing 2D can-leak preset uses `D = 0.15 m` and `z = 0.50 m`. The 3D line simulation uses the CAD values above. The 2D preset remains the analytical sound-camera baseline.

## 2. Derived imaging limits at the CAD pose

```text
f_alias = c / (2 * d_min) = 343.0 / (2 * 0.013287) ≈ 12.91 kHz
Δx_Rayleigh = 1.22 * λ * z / D
            = 1.22 * 0.008575 * 0.335 / 0.1486
            ≈ 23.6 mm
```

| Limit | Value | Implication |
|---|---|---|
| Spatial aliasing | `f0 = 40 kHz > f_alias ≈ 12.91 kHz` | The CAD layout is sparse at the leak band. Grating lobes and elevated sidelobes are expected. The UI must show `f_alias` and an alias warning. |
| Rayleigh resolution | ≈ 23.6 mm | Smaller than the 45 mm can diameter; a leak can be associated with one can if the peak is gated to that can. |
| Stand-off attenuation | `α * 0.335 ≈ 0.44 dB` | Small compared with spreading loss; still included. |
| Spreading, 0.10 m → 0.335 m | `20 log10(0.335/0.10) ≈ 10.5 dB` | Dominant geometric loss on this line. |

Do not “fix” the alias condition by substituting the 2D Underbrink preset geometry. The demo array is the CAD SonicCam-64 baffle.

## 3. Pinhole leak source

A leaking can carries one source attached to the can body.

### 3.1 Default source pose

Until a scenario sets otherwise:

- Can-local leak: mid-body, facing the array (`+X` side of the can).
- World position while the can is on the belt at station `Y_can`:

```text
p_src = ( +0.0225,  Y_can,  0.067 )   metres
```

The 22.5 mm X offset is the can radius. Height 67 mm is the can axis.

### 3.2 Source level

`L_src` is the leak SPL at reference distance `r0 = 0.10 m`, default **86 dB** so the Tab 2 mockup peak (`Max 86,0 dB`) is a reachable nominal case, not a hard-coded display value. The live peak is always computed.

Narrowband complex amplitude at the reference distance:

```text
A0 = p_ref * 10^(L_src / 20)
p_ref = 20e-6 Pa
```

### 3.3 Propagation to microphone m

Distance:

```text
r_m = || p_src - p_m ||
```

Spreading and atmospheric loss, from `AGENT.md`:

```text
SPL(r) = SPL(r0) - 20*log10(r / r0) - α*(r - r0)
```

Equivalent linear pressure, with spherical-wave phase:

```text
p_m = A0 * (r0 / r_m) * 10^(-α*(r_m - r0)/20) * exp(-j * k * r_m)
k = 2 * π * f / c
```

`r_m` is clamped below at `1e-4 m`.

Optional jet directivity, off by default, available as a later complexity step:

```text
G(θ) = max(G_min, cos(θ)^n)
```

where `θ` is the angle between the leak outward normal and the vector from source to microphone. Default `n = 0` (omnidirectional) until the inverse-square baseline is verified.

### 3.4 Can motion during a frame

A beamforming frame of `N` samples lasts `T_frame = N / fs`. At 0.50 m/s and `N = 2048`, the can moves 10.7 mm during the frame. The default engine uses the source position at the frame midpoint. A verification case compares midpoint steering against a frozen-source baseline.

## 4. Microphone array model

Microphone `m` world position comes from `SCENE_SPEC.md` §4.2 and §5, converted to metres.

Received narrowband snapshot for one source, plus noise:

```text
x_m = p_m + n_sensor,m + n_bg,m
```

| Term | Model |
|---|---|
| `n_sensor,m` | Uncorrelated complex Gaussian, variance set by SNR relative to mean received leak power. Deterministic PRNG, seed default `20190422`, matching the 2D simulator’s `mulberry32` lineage. |
| `n_bg,m` | Industrial background, §7 |
| Position jitter | Optional `σ_pos`, default 0 |
| Phase mismatch | Optional `σ_φ`, default 0 |

Hardware alignment, not a PDM emulator:

- Knowles `SPH0641LU4H-1`, ultrasonic response to ~80 kHz.
- Front-end delivers 96 kS/s PCM.
- Simulation starts from PCM snapshots or from the equivalent narrowband phasors. The concept demo default is the narrowband phasor path, which matches `acoustic_beamforming_sim.html`. A PCM path may be added after the phasor path passes verification.

Channel count is 64. The engine must also run 16- and 32-channel subsets for prototype comparisons, using the first `M` IDs only when a subset is requested, and must report the resulting `d_min` and `f_alias`.

## 5. Cross-spectral matrix

For `M` microphones, one analysis frequency `f`:

```text
C = (1/K) * Σ_k  x_k * x_k^H
```

`K` is the number of snapshots in the frame. The demo default is `K = 1` narrowband snapshot per state tick, which is enough for the concept demo and matches the 2D simulator’s rank-1 CSM. A multi-snapshot mode (`K ≥ 8`) is the verification mode for noise averaging.

CSM storage: `complex128` or paired `float64` real/imag arrays of shape `(M, M)`. No Python lists of phasors in the hot path.

### 5.1 Diagonal removal

Default can-leak algorithm: **DAS + DR**, same policy as the 2D can-leak preset.

```text
C_ii ← 0
C_ij ← C_ij / max(0.1, 1 - 1/M)    for i ≠ j
```

DR is also applied before CLEAN.

### 5.2 Steering and DAS power

Scan point `q` on the inspection plane (`SCENE_SPEC.md` §9).

Near-field steering, amplitude-normalized consistently with the 2D simulator:

```text
r_m(q) = || q - p_m ||
g_m(q) = w_m * (r_m(q) / r_ref) * exp(-j * k * r_m(q))
```

`r_ref` is the stand-off 0.335 m. Weights `w_m` default to uniform; optional radial Hann shading is allowed.

Beamformer output:

```text
P(q) = g(q)^H * C * g(q)
L(q) = 10 * log10( max(P(q), 1e-20) / p_ref^2 )
```

The map stores `L(q)` as `float32`.

### 5.3 CLEAN

Optional iterative deconvolution, same role as the 2D simulator:

1. Find the map peak.
2. Subtract `γ` times the PSF centred on that peak.
3. Accumulate the clean component.
4. Stop at the iteration limit or residual floor.

Defaults: loop gain `γ = 0.25`, iterations `25`. CLEAN is not required for the first closed-loop demo; DAS+DR is.

## 6. Scan grid and profiles

| Preset | Grid | Plane |
|---|---|---|
| Default | 65 × 65 | `X = 0`, Y and Z ranges in `SCENE_SPEC.md` §9 |
| Low-power | 41 × 41 | same plane |

Profiles, pixel-aligned with the heatmap:

- Horizontal cut: `L(V)` at the current `U` of the crosshair.
- Vertical cut: `L(U)` at the current `V` of the crosshair.

Crosshair defaults to the map peak after each beamforming update, and can be moved by click, matching the 2D simulator interaction.

Reported map telemetry:

- `max_db`
- peak `(Y, Z)` and equivalent `(U, V)`
- −3 dB beamwidth on both cuts
- MSR
- localization error versus the known source, when a source is present

## 7. Industrial background noise

Background is band-limited around the analysis frequency so it represents residual energy after the ultrasonic front-end, not the full factory spectrum.

| Component | Default | Behaviour |
|---|---|---|
| Diffuse ultrasonic floor | 20 dB below nominal leak power at the array | Spatially smooth; raises the map floor |
| Low-frequency machinery leak-through | off by default | Optional tonal interferer at a configured frequency; used to show why the 40 kHz band is preferred |
| Belt / kicker impulsive noise | off by default | Short burst when the rod strokes; must not by itself cross the leak threshold in the nominal scenario |

SNR control on Tab 1 sets the sensor-noise variance exactly as the 2D simulator does:

```text
noise_var = max_signal_power * 10^(-SNR_dB / 10)
```

Default SNR: **20 dB**, matching the 2D can-leak preset.

## 8. Detection observables

The control layer consumes a compact acoustic result, not the raw CSM:

```text
peak_db
peak_y_m, peak_z_m
peak_u_m, peak_v_m
margin_db = peak_db - threshold_db
background_db          # median map level
beamwidth_u_m, beamwidth_v_m
alias_flag             # true when f > f_alias
```

A can is acoustically associated when the peak lies inside that can’s gate:

```text
|Y_peak - Y_can| ≤ 25 mm
|Z_peak - 67 mm| ≤ 40 mm
```

Gate sizes are verification parameters. They are larger than the Rayleigh width so a correct peak still associates, and smaller than the default 200 mm can pitch so neighbouring cans do not share one peak.

## 9. Processing budget

| Step | Default cost target on a laptop CPU |
|---|---|
| Build C, M = 64, K = 1 | < 2 ms |
| 65 × 65 DAS map | < 12 ms |
| Profiles and metrics | < 1 ms |
| Total acoustic update | < 15 ms, inside the 25 Hz tick |

If the map exceeds the budget, the backend drops to the 41 × 41 grid and reports `grid: 41`.

## 10. Analytical checks required before scene complexity

These checks run with a stationary source and no conveyor motion:

1. **Free-field level.** One source, one microphone, compare received SPL with §3.3. Tolerance 0.2 dB.
2. **Inverse square.** Move the source or mic; ΔSPL between two ranges matches `20 log10(r2/r1)` within 0.2 dB before attenuation is enabled.
3. **Attenuation.** With `α = 1.3 dB/m`, extra loss over distance `d` equals `1.3 * d` within 0.05 dB.
4. **Single-source PSF.** Peak of the DAS+DR map lies on the source within one grid cell at high SNR.
5. **Alias telemetry.** With CAD `d_min`, reported `f_alias` is 12.91 kHz ± 0.05 kHz, and the 40 kHz case raises the alias flag.

Reflections, directivity, multi-can sources, and impulsive kicker noise are added only after these checks pass.

## 11. What this model does not claim

- It is not a PDM, FPGA, or USB timing model.
- It is not a measured SPH0641LU4H-1 sensitivity curve.
- It does not treat the 2D preset stand-off of 0.50 m as the line stand-off.
- It does not hide the CAD array’s 12.91 kHz alias frequency.
