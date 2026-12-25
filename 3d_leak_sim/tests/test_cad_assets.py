from __future__ import annotations

import json
import struct
from pathlib import Path

from fastapi.testclient import TestClient

from leak_sim.api import EngineHost, create_app
from leak_sim.assets import REQUIRED_GLB, cad_dir, detect_asset_mode
from leak_sim.config import SimConfig

# Real CAD triangle counts are far above a 12-triangle box. Conveyor tessellation
# of the racetrack solid is a few hundred triangles; cans and the baffle are thousands.
MIN_TRIANGLES = {
    "conveyor-belt.glb": 100,
    "aerosol-can.glb": 1000,
    "mic-array.glb": 1000,
    "pneumatic_1.glb": 200,
    "pneumatic_2.glb": 40,
}

# Local-frame bounds from simulation_3dsetup.FCStd, metres, with tessellation slack.
EXPECTED_BBOX = {
    "conveyor-belt.glb": ((-0.031, -0.546, -0.091), (0.031, 0.546, 0.001)),
    "aerosol-can.glb": ((-0.025, -0.068, -0.024), (0.025, 0.102, 0.024)),
    "mic-array.glb": ((-0.089, -0.089, -0.008), (0.089, 0.089, 0.003)),
    "pneumatic_1.glb": ((-0.038, -0.001, -0.038), (0.038, 0.156, 0.046)),
    "pneumatic_2.glb": ((-0.023, -0.006, -0.023), (0.023, 0.136, 0.023)),
}


def _read_glb(path: Path) -> dict:
    data = path.read_bytes()
    assert data[:4] == b"glTF", f"{path.name} missing glTF magic"
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF"
    assert version == 2
    assert length == len(data)
    json_len, json_type = struct.unpack_from("<I4s", data, 12)
    assert json_type == b"JSON"
    gltf = json.loads(data[20 : 20 + json_len])
    return gltf


def test_manifest_is_freecad_source():
    manifest = json.loads((cad_dir() / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["source"] == "freecad"
    assert manifest["source_file"] == "simulation_3dsetup.FCStd"
    assert manifest["units"] == "m"
    assert manifest["frame"] == "body_local_z_up"
    names = {node["mesh"] for node in manifest["nodes"]}
    assert names == set(REQUIRED_GLB)
    rod = next(n for n in manifest["nodes"] if n["name"] == "pneumatic_2")
    assert rod["stroke"]["saved_cad_mm"] == -75.0
    assert rod["local_translation_m"][1] == 0.0
    can = next(n for n in manifest["nodes"] if n["name"] == "aerosol-can")
    assert can["triangle_count"] > 12
    belt = next(n for n in manifest["nodes"] if n["name"] == "conveyor-belt")
    assert belt["bbox_max_m"][2] <= 0.001
    assert belt["bbox_min_m"][2] <= -0.089


def test_glb_files_are_real_cad_meshes():
    folder = cad_dir()
    total = 0
    for name in REQUIRED_GLB:
        path = folder / name
        assert path.is_file(), name
        gltf = _read_glb(path)
        accessors = gltf["accessors"]
        prim = gltf["meshes"][0]["primitives"][0]
        assert "POSITION" in prim["attributes"]
        assert "NORMAL" in prim["attributes"]
        assert "indices" in prim
        idx = accessors[prim["indices"]]
        assert idx["componentType"] in (5123, 5125)
        triangles = idx["count"] // 3
        assert triangles >= MIN_TRIANGLES[name], f"{name} looks like a stand-in ({triangles} tris)"
        pos = accessors[prim["attributes"]["POSITION"]]
        lo, hi = EXPECTED_BBOX[name]
        for i in range(3):
            assert pos["min"][i] >= lo[i] - 1e-4
            assert pos["max"][i] <= hi[i] + 1e-4
            assert pos["min"][i] <= lo[i] + 0.01
            assert pos["max"][i] >= hi[i] - 0.01
        total += path.stat().st_size
    assert total < 3_000_000


def test_detect_asset_mode_and_scene_report_glb():
    assert detect_asset_mode() == "glb"
    host = EngineHost(SimConfig(auto_grid_fallback=False, max_cans=2, leak_can_ids=(1,)))
    with TestClient(create_app(host=host)) as client:
        health = client.get("/api/health").json()
        assert health["assets"] == "glb"
        scene = client.get("/api/scene").json()
        assert scene["assets"]["mode"] == "glb"
        glb = client.get("/assets/cad/conveyor-belt.glb")
        assert glb.status_code == 200
        assert glb.content[:4] == b"glTF"
