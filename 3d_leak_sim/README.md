# 3d_leak_sim — Stetho 3D can-leak simulator

Python MBD engine plus the two-tab web shell: Tab 1 Three.js viewport and environment controls, Tab 2 Stetho Detection UI (heatmap, profiles, KPIs, System Log).

## Quick Start

```bash
python3 -m pip install -r requirements.txt
python3 -m pip install -e .
python3 -m leak_sim
```

Equivalent turnkey helpers: `python3 run_demo.py` from this directory or from the repository root.

| Flag | Effect |
|---|---|
| *(default)* | Open the native `pywebview` window |
| `--browser` | Open the system browser instead |
| `--headless` / `--no-open` | Serve FastAPI and the web shell only |
| `--preset nominal` | Load a stakeholder preset (`nominal`, `high_noise`, `subtle_leak`, `high_speed`) |
| `--port 8765` | Preferred port; a free port is chosen automatically if it is busy |

Verification sweep:

```bash
python3 -m pytest
python3 scripts/run_verification.py --out verification_out
```

See the repository `README.md` for install notes, API endpoints, and the committed `docs/VERIFICATION_REPORT.md`.
