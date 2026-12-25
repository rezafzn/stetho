#!/usr/bin/env python3
"""Turnkey launcher for the Stetho 3D can-leak concept demo."""

from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "3d_leak_sim" / "src"
if str(SRC) not in sys.path:
    sys.path.insert(0, str(SRC))

from leak_sim.launcher import launch  # noqa: E402


if __name__ == "__main__":
    raise SystemExit(launch())
