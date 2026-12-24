# UI and Application Specification

| Field | Value |
|---|---|
| Document | `docs/UI_AND_APP_SPEC.md` |
| Desktop wrapper | `pywebview` |
| Backend | FastAPI + NumPy + WebSockets |
| Frontend | Two-tab web shell |
| Detection UI reference | Stetho mockup (sidebar KPIs, heatmap, profile cuts, system log) |
| Acoustic canvas reference | `acoustic_beamforming_sim.html` |
| Contract stability | The same frontend must later connect to the Orange Pi 5 pipeline with no UI rewrite |

This document is the implementation contract for the concept demo. Application code is out of scope for the planning change that introduced it.

## 1. Runtime topology

```text
pywebview window  --or--  system browser
        |
        |  HTTP + WebSocket, localhost
        v
FastAPI process
  - static web shell
  - deterministic sim clock
  - kinematics, acoustics, control
  - /ws/state stream at 20-30 Hz
```

| Mode | Behaviour |
|---|---|
| Desktop | `pywebview` opens the local FastAPI URL in the native OS webview |
| Browser fallback | The same URL opens in Chrome, Edge, Firefox, or Safari |
| Future edge | Tab 2 connects to the Orange Pi WebSocket that speaks this contract; Tab 1 may be hidden |

Default bind: `127.0.0.1:8765`. The UI never owns belt integration, CSM formation, or reject decisions.

## 2. Visual system

Reuse the workstation tokens from `acoustic_beamforming_sim.html`:

| Token | Value |
|---|---|
| Canvas | `#000000` |
| Panel | `#0a0a0a` |
| Raised | `#141414` |
| Border | `rgba(255,255,255,0.11)` |
| Text | `#f4f4f4` / `#b0b0b0` |
| Pass | `#4cc38a` or the mockup green |
| Leak | `#f05a5f` or the mockup red |
| Sans | Inter |
| Telemetry | JetBrains Mono, `tabular-nums` |

Canvas elements scale by `window.devicePixelRatio`. Heatmap and profile cuts stay pixel-aligned on shared axes. Colour map: the existing inferno-like map from the 2D simulator, unless Tab 2 is matching the mockup colour bar, which runs green → yellow → red with a numeric dB scale. Tab 2 uses the mockup colour bar. Tab 1 overlay may use the same bar so both tabs agree.

## 3. Application shell

Top-level chrome:

- Product name **Stetho**
- Two tabs: **Simulation** (Tab 1) and **Detection** (Tab 2)
- Connection pill: `sim` or `edge`, plus stream rate
- Run state: `IDLE` / `RUNNING` / `PAUSED` / `BUDGET_OPEN` / `FAULT`

Tab choice is local UI state. Both tabs read the same latest state snapshot.

## 4. Tab 1 — 3D simulation and environment

### 4.1 Viewport

Three.js scene, Z-up, meshes from the CAD pipeline or the parametric fallback (`SCENE_SPEC.md` §8).

Live elements:

- Conveyor
- Moving cans, including reject motion
- Microphone array baffle and port markers
- Pneumatic barrel and animated rod
- Acoustic heatmap or beam overlay on the inspection plane
- Optional station markers at `Y = 430`, `100`, `5`, and `−430` mm

Camera: orbit, pan, zoom. Default view shows the belt, array, and kicker together, similar to the FreeCAD screenshots.

### 4.2 Controls

| Control | Default | Notes |
|---|---|---|
| Run / Pause / Reset | Reset | Reset clears counters and retracts the rod |
| Belt speed | 0.50 m/s | 0.10–1.00 m/s; budget clamp visible |
| Can pitch | 200 mm | Spawn spacing |
| Leak enable | on for the scenario can | Per-scenario script plus manual inject |
| Leak SPL at 0.10 m | 86 dB | `ACOUSTIC_MODEL.md` |
| SNR | 20 dB | |
| Background floor | on | |
| Threshold | 70 dB | |
| Algorithm | DAS+DR | DAS, DAS+DR, CLEAN |
| Grid | 65 | 41 or 65 |
| High-speed policy | `slow_belt` | `CONTROL_ARCHITECTURE.md` §7 |
| Seed | 20190422 | Deterministic noise |

### 4.3 Tab 1 telemetry

Always visible: `t_sim`, belt speed, `T_available`, `T_need`, budget margin, `f_alias`, alias flag, peak dB, localization error, can/pass/leak counts, actuator stroke, asset mode (`glb` or `parametric`).

## 5. Tab 2 — Stetho detection UI

Layout matches the mockup.

### 5.1 Left sidebar

- Header: menu glyph, **Stetho**, product mark
- Sub-tabs: **Object** and **Sensor**
- KPI cards:
  - **Can Count** — large neutral number
  - **Pass** — large green number
  - **Leak Count** — large red number
- Footer: **Settings**

Object shows the KPI cards and the latest can decision. Sensor shows array health: channel count, `fs`, `f_alias`, SNR, and stream rate. Settings opens threshold, speed, and connection fields; it does not invent a second control model.

The mockup numbers 359 / 356 / 3 are visual references for typography and colour, not initial counter values. Counters start at zero on reset.

### 5.2 Centre viewport

- Title readout: `Max {peak} dB` with one decimal, using a comma or period consistently with the locale setting; default period.
- 2D heatmap of the latest acoustic map
- Crosshair at the selected peak or click point
- Vertical colour bar, low at the bottom, high at the top
- Bottom horizontal 1D profile
- Right vertical 1D profile
- Axes labelled in millimetres on array `V` (horizontal) and `U` (vertical)

Clicking the heatmap moves the crosshair and refreshes both profiles. Profiles are dB curves on a shared scale with the colour bar.

### 5.3 Right panel — System Log

Header **System Log**. Entries:

```text
DD/MM/YYYY(HH:MM): <message>
```

The mockup stamp `23/12/2026(01:52)` is the format reference. Messages include run start, leak confirmation with can id and peak dB, reject fire, reject result, budget-open warning, and faults. The log is append-only for the session and capped at 500 entries.

## 6. HTTP API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/` | Web shell |
| `GET` | `/api/health` | Liveness and mode |
| `GET` | `/api/scene` | Static scene manifest: transforms, mic coordinates, stations |
| `GET` | `/api/config` | Current configuration |
| `POST` | `/api/config` | Patch configuration |
| `POST` | `/api/command` | Run, pause, reset, inject leak, set speed |
| `GET` | `/api/snapshot` | Latest state, same schema as the WebSocket payload |

### 6.1 `GET /api/health`

```json
{
  "ok": true,
  "mode": "sim",
  "version": "0.1.0",
  "stream_hz": 25
}
```

`mode` is `sim` on the demo backend and `edge` on the future Orange Pi service.

### 6.2 `POST /api/command`

```json
{
  "cmd": "run",
  "args": {}
}
```

Allowed `cmd` values: `run`, `pause`, `reset`, `inject_leak`, `set_speed`, `set_threshold`.

```json
{ "cmd": "set_speed", "args": { "v_belt_m_s": 0.5 } }
```

```json
{ "cmd": "inject_leak", "args": { "can_id": 4, "spl_db": 86.0 } }
```

Response:

```json
{ "ok": true, "cmd": "set_speed", "t_sim_s": 12.48 }
```

Errors use HTTP 400 with `{ "ok": false, "error": "..." }`.

### 6.3 `POST /api/config`

Partial update. Unknown keys are rejected.

```json
{
  "v_belt_m_s": 0.5,
  "snr_db": 20,
  "threshold_db": 70,
  "algorithm": "dr",
  "grid_n": 65,
  "seed": 20190422,
  "high_speed_policy": "slow_belt"
}
```

`algorithm` is one of `das`, `dr`, `clean`.

## 7. WebSocket contract

Endpoint: `GET /ws/state` upgraded to WebSocket.

Server messages are JSON text frames. Binary frames are reserved for a future raw-map path and are not required for the first demo.

### 7.1 Server → client state

Published at 20–30 Hz, default 25 Hz.

```json
{
  "type": "state",
  "mode": "sim",
  "seq": 1842,
  "t_sim_s": 12.48,
  "line_state": "RUNNING",
  "belt": {
    "v_belt_m_s": 0.5,
    "v_max_m_s": 0.764
  },
  "budget": {
    "d_kick_m": 0.095,
    "T_available_ms": 190.0,
    "T_need_ms": 124.3,
    "margin_ms": 65.7,
    "budget_ok": true,
    "policy": "slow_belt"
  },
  "kpis": {
    "can_count": 12,
    "pass_count": 11,
    "leak_count": 1
  },
  "actuator": {
    "state": "RETRACTED",
    "stroke_s": 0.0,
    "pnemOn_mm": 0.0
  },
  "cans": [
    {
      "can_id": 12,
      "x_m": 0.0,
      "y_m": 0.118,
      "z_m": 0.067,
      "state": "IN_WINDOW",
      "leak": false,
      "peak_db": 54.2
    }
  ],
  "acoustic": {
    "f_hz": 40000,
    "fs_hz": 96000,
    "M": 64,
    "algorithm": "dr",
    "grid_n": 65,
    "map_layout": "u_fastest",
    "f_alias_hz": 12910,
    "alias_flag": true,
    "max_db": 86.0,
    "peak_u_m": 0.002,
    "peak_v_m": -0.018,
    "peak_y_m": 0.118,
    "peak_z_m": 0.069,
    "loc_error_mm": 4.1,
    "margin_db": 16.0,
    "threshold_db": 70.0,
    "map_db": "<base64 float32 little-endian, row-major, length grid_n*grid_n>",
    "profile_u_db": "<base64 float32, length grid_n>",
    "profile_v_db": "<base64 float32, length grid_n>",
    "crosshair": { "u_index": 33, "v_index": 31 }
  },
  "assets": {
    "mode": "glb"
  }
}
```

Rules:

- `map_db` is row-major with `U` varying fastest or with an explicit `map_layout` field; the first implementation uses `"map_layout": "u_fastest"` and must send that field.
- Clients that only need KPIs may ignore `map_db`.
- `seq` increases by one per published state.
- The edge pipeline must emit the same `type: "state"` object. Simulation-only fields (`loc_error_mm`, known can poses) may be null in `edge` mode; the UI must tolerate nulls.

### 7.2 Server → client log

```json
{
  "type": "log",
  "t_wall": "23/12/2026(01:52)",
  "level": "info",
  "message": "LEAK can_id=12 peak=86.0 dB Y=118 mm"
}
```

`level` is `info`, `warn`, or `fault`.

### 7.3 Client → server

The primary control path is HTTP. The socket may accept the same command object as `/api/command` for clients that only hold a WebSocket, including the future edge UI:

```json
{ "type": "command", "cmd": "pause", "args": {} }
```

The server replies with the next `state` and, when useful, a `log` message. It does not invent a second schema.

### 7.4 Crosshair update

```json
{ "type": "crosshair", "u_index": 20, "v_index": 40 }
```

The backend recomputes profiles from the latest map and includes them in the next state. The click does not rerun beamforming.

## 8. Edge compatibility rules

1. Tab 2 renders only fields in §7. It does not call simulation-only HTTP routes for KPIs, heatmap, profiles, or logs.
2. Connection target is a single base URL. Demo default is the local FastAPI origin. Edge default will be the Orange Pi origin.
3. `mode` changes labels only. It does not change layout.
4. If `cans` is empty in edge mode, Tab 2 still shows KPIs, heatmap, and log.
5. No UI rewrite is required to swap `sim` for `edge`.

## 9. Performance rules for the shell

- Keep the last state object; do not accumulate maps.
- Decode `map_db` into a reused `Float32Array`.
- Three.js updates poses from `cans` and `actuator.stroke_s`; it does not extrapolate the control decision.
- If a state frame arrives late, drop intermediate frames and render the newest `seq`.
- Tab 1 may pause WebGL when the browser tab is hidden; the backend clock continues unless the operator pauses the line.

## 10. Out of scope for the first UI

- User accounts
- Multi-line dashboards
- Editing CAD from the browser
- Direct microphone streaming in the concept demo
