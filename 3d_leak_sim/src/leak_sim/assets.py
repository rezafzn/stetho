"""Locate the web shell and report CAD / parametric asset mode."""

from __future__ import annotations

from pathlib import Path

REQUIRED_GLB = (
    "conveyor-belt.glb",
    "aerosol-can.glb",
    "mic-array.glb",
    "pneumatic_1.glb",
    "pneumatic_2.glb",
)


def package_dir() -> Path:
    return Path(__file__).resolve().parent


def sim_root() -> Path:
    # src/leak_sim -> 3d_leak_sim
    return package_dir().parents[1]


def web_root() -> Path:
    candidates = (
        sim_root() / "web",
        package_dir() / "web",
    )
    for path in candidates:
        if (path / "index.html").is_file():
            return path
    return candidates[0]


def cad_dir() -> Path:
    return web_root() / "assets" / "cad"


def detect_asset_mode() -> str:
    folder = cad_dir()
    manifest_path = folder / "manifest.json"
    if not manifest_path.is_file():
        return "parametric"
    try:
        import json

        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return "parametric"
    if manifest.get("source") != "freecad":
        return "parametric"
    if all((folder / name).is_file() for name in REQUIRED_GLB):
        return "glb"
    return "parametric"
