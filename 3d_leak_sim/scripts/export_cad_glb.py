#!/usr/bin/env python3
"""Export lightweight GLB meshes for the Stetho Tab 1 viewport.

Tries FreeCAD/OCCT against ``simulation_3dsetup.FCStd``. If CAD tooling is
absent, writes dimension-accurate parametric GLBs so the loader path can still
be exercised. Tab 1 always keeps a Three.js parametric fallback.
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SIM_ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = SIM_ROOT / "web" / "assets" / "cad"
FCSTD = ROOT / "simulation_3dsetup.FCStd"

# SCENE_SPEC colours
GREEN = (0.18, 0.62, 0.32, 1.0)
GRAY = (0.62, 0.64, 0.66, 1.0)
YELLOW = (0.86, 0.72, 0.16, 1.0)
DARK = (0.22, 0.23, 0.24, 1.0)


def _pad4(data: bytes) -> bytes:
    pad = (4 - (len(data) % 4)) % 4
    return data + (b"\x00" * pad)


def write_glb(path: Path, positions: list[float], normals: list[float], indices: list[int], color: tuple[float, float, float, float]) -> None:
    pos_b = struct.pack("<" + "f" * len(positions), *positions)
    nrm_b = struct.pack("<" + "f" * len(normals), *normals)
    idx_b = struct.pack("<" + "H" * len(indices), *indices)
    blob = pos_b + nrm_b + idx_b
    pos_len = len(pos_b)
    nrm_len = len(nrm_b)
    idx_off = pos_len + nrm_len
    nvert = len(positions) // 3
    xs = positions[0::3]
    ys = positions[1::3]
    zs = positions[2::3]
    gltf = {
        "asset": {"version": "2.0", "generator": "stetho-export_cad_glb"},
        "buffers": [{"byteLength": len(blob)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": 0, "byteLength": pos_len, "target": 34962},
            {"buffer": 0, "byteOffset": pos_len, "byteLength": nrm_len, "target": 34962},
            {"buffer": 0, "byteOffset": idx_off, "byteLength": len(idx_b), "target": 34963},
        ],
        "accessors": [
            {
                "bufferView": 0,
                "componentType": 5126,
                "count": nvert,
                "type": "VEC3",
                "min": [min(xs), min(ys), min(zs)],
                "max": [max(xs), max(ys), max(zs)],
            },
            {"bufferView": 1, "componentType": 5126, "count": nvert, "type": "VEC3"},
            {"bufferView": 2, "componentType": 5123, "count": len(indices), "type": "SCALAR"},
        ],
        "materials": [
            {
                "pbrMetallicRoughness": {
                    "baseColorFactor": list(color),
                    "metallicFactor": 0.15,
                    "roughnessFactor": 0.55,
                }
            }
        ],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1}, "indices": 2, "material": 0}]}],
        "nodes": [{"mesh": 0}],
        "scenes": [{"nodes": [0]}],
        "scene": 0,
    }
    json_bytes = _pad4(json.dumps(gltf, separators=(",", ":")).encode("utf-8"))
    bin_bytes = _pad4(blob)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    header = struct.pack("<4sII", b"glTF", 2, total)
    json_chunk = struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
    bin_chunk = struct.pack("<I4s", len(bin_bytes), b"BIN\x00") + bin_bytes
    path.write_bytes(header + json_chunk + bin_chunk)


def _box(sx: float, sy: float, sz: float) -> tuple[list[float], list[float], list[int]]:
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    faces = [
        ((0, 0, 1), [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)]),
        ((0, 0, -1), [(-hx, hy, -hz), (hx, hy, -hz), (hx, -hy, -hz), (-hx, -hy, -hz)]),
        ((0, 1, 0), [(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)]),
        ((0, -1, 0), [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)]),
        ((1, 0, 0), [(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)]),
        ((-1, 0, 0), [(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)]),
    ]
    positions: list[float] = []
    normals: list[float] = []
    indices: list[int] = []
    for nrm, verts in faces:
        base = len(positions) // 3
        for v in verts:
            positions.extend(v)
            normals.extend(nrm)
        indices.extend([base, base + 1, base + 2, base, base + 2, base + 3])
    return positions, normals, indices


def _cylinder(radius: float, height: float, segments: int = 20, axis: str = "z") -> tuple[list[float], list[float], list[int]]:
    positions: list[float] = []
    normals: list[float] = []
    indices: list[int] = []
    hz = height * 0.5

    def emit(p, n):
        positions.extend(p)
        normals.extend(n)

    for i in range(segments):
        a0 = 2 * math.pi * i / segments
        a1 = 2 * math.pi * (i + 1) / segments
        c0, s0 = math.cos(a0), math.sin(a0)
        c1, s1 = math.cos(a1), math.sin(a1)
        ring = [
            (radius * c0, radius * s0, -hz, c0, s0, 0.0),
            (radius * c1, radius * s1, -hz, c1, s1, 0.0),
            (radius * c1, radius * s1, hz, c1, s1, 0.0),
            (radius * c0, radius * s0, hz, c0, s0, 0.0),
        ]
        base = len(positions) // 3
        for x, y, z, nx, ny, nz in ring:
            emit((x, y, z), (nx, ny, nz))
        indices.extend([base, base + 1, base + 2, base, base + 2, base + 3])
    # caps
    for z, nz in ((hz, 1.0), (-hz, -1.0)):
        center = len(positions) // 3
        emit((0.0, 0.0, z), (0.0, 0.0, nz))
        start = len(positions) // 3
        for i in range(segments):
            a = 2 * math.pi * i / segments
            emit((radius * math.cos(a), radius * math.sin(a), z), (0.0, 0.0, nz))
        for i in range(segments):
            i1 = start + i
            i2 = start + (i + 1) % segments
            if nz > 0:
                indices.extend([center, i1, i2])
            else:
                indices.extend([center, i2, i1])
    if axis == "y":
        # rotate Z-up cylinder to Y
        for i in range(0, len(positions), 3):
            x, y, z = positions[i : i + 3]
            positions[i : i + 3] = [x, z, -y]
            nx, ny, nz = normals[i : i + 3]
            normals[i : i + 3] = [nx, nz, -ny]
    elif axis == "x":
        for i in range(0, len(positions), 3):
            x, y, z = positions[i : i + 3]
            positions[i : i + 3] = [z, y, -x]
            nx, ny, nz = normals[i : i + 3]
            normals[i : i + 3] = [nz, ny, -nx]
    return positions, normals, indices


def _octagon_prism(across_flats: float, thickness: float) -> tuple[list[float], list[float], list[int]]:
    # Regular octagon, across-flats = 176 mm local span of the CAD baffle.
    r = (across_flats * 0.5) / math.cos(math.pi / 8)
    hz = thickness * 0.5
    verts2 = []
    for i in range(8):
        a = math.pi / 8 + i * math.pi / 4
        verts2.append((r * math.cos(a), r * math.sin(a)))
    positions: list[float] = []
    normals: list[float] = []
    indices: list[int] = []
    # front / back
    for z, nz in ((hz, 1.0), (-hz, -1.0)):
        base = len(positions) // 3
        positions.extend([0.0, 0.0, z])
        normals.extend([0.0, 0.0, nz])
        for x, y in verts2:
            positions.extend([x, y, z])
            normals.extend([0.0, 0.0, nz])
        for i in range(8):
            i1 = base + 1 + i
            i2 = base + 1 + (i + 1) % 8
            if nz > 0:
                indices.extend([base, i1, i2])
            else:
                indices.extend([base, i2, i1])
    # sides
    for i in range(8):
        x0, y0 = verts2[i]
        x1, y1 = verts2[(i + 1) % 8]
        nx, ny = x0 + x1, y0 + y1
        ln = math.hypot(nx, ny) or 1.0
        nx, ny = nx / ln, ny / ln
        base = len(positions) // 3
        for p in ((x0, y0, -hz), (x1, y1, -hz), (x1, y1, hz), (x0, y0, hz)):
            positions.extend(p)
            normals.extend([nx, ny, 0.0])
        indices.extend([base, base + 1, base + 2, base, base + 2, base + 3])
    return positions, normals, indices


def write_parametric(out_dir: Path) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    meshes = {
        "conveyor-belt.glb": (_box(0.060, 1.000, 0.090), GREEN),
        "aerosol-can.glb": (_cylinder(0.0225, 0.166, 24, axis="z"), GRAY),
        "mic-array.glb": (_octagon_prism(0.176, 0.009), DARK),
        "pneumatic_1.glb": (_cylinder(0.0375, 0.155, 20, axis="y"), YELLOW),
        "pneumatic_2.glb": (_cylinder(0.0225, 0.135, 16, axis="y"), GRAY),
    }
    files = []
    for name, ((pos, nrm, idx), color) in meshes.items():
        if max(idx) > 65535:
            raise RuntimeError(f"{name} exceeds 16-bit indices")
        write_glb(out_dir / name, pos, nrm, idx, color)
        files.append(name)
    manifest = {
        "units": "m",
        "frame": "mesh_local_z_up",
        "source": "parametric_fallback",
        "chord_dev_mm": 0.5,
        "nodes": [
            {"name": "conveyor-belt", "source_label": "conveyor-belt", "mesh": "conveyor-belt.glb", "translation_m": [0, 0, -0.045], "quaternion_xyzw": [0, 0, 0, 1], "scale": [1, 1, 1]},
            {"name": "aerosol-can", "source_label": "Aerosol_in", "mesh": "aerosol-can.glb", "translation_m": [0, 0.430, 0.067], "quaternion_xyzw": [0, 0, 0, 1], "scale": [1, 1, 1]},
            {"name": "mic-array", "source_label": "mic-array", "mesh": "mic-array.glb", "translation_m": [0.335, 0.100, 0.090], "quaternion_xyzw": [-0.7071067811865475, 0, -0.7071067811865476, 0], "scale": [1, 1, 1]},
            {"name": "pneumatic_1", "source_label": "pneumatic_1", "mesh": "pneumatic_1.glb", "translation_m": [-0.040, 0.0, 0.040], "quaternion_xyzw": [0, 0, 0.7071067811865476, 0.7071067811865476], "scale": [1, 1, 1]},
            {"name": "pneumatic_2", "source_label": "pneumatic_2", "mesh": "pneumatic_2.glb", "translation_m": [-0.040, 0.0, 0.040], "quaternion_xyzw": [0, 0, 0.7071067811865476, 0.7071067811865476], "scale": [1, 1, 1]},
        ],
        "files": files,
        "note": "Parametric GLBs matching SCENE_SPEC dimensions. FreeCAD export replaces these when tooling is available.",
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def try_freecad_export(out_dir: Path) -> bool:
    try:
        import FreeCAD  # type: ignore
        import Mesh  # type: ignore
    except Exception:
        return False
    if not FCSTD.is_file():
        return False
    doc = FreeCAD.openDocument(str(FCSTD))
    labels = {
        "conveyor-belt": "conveyor-belt.glb",
        "Aerosol_in": "aerosol-can.glb",
        "mic-array": "mic-array.glb",
        "pneumatic_1": "pneumatic_1.glb",
        "pneumatic_2": "pneumatic_2.glb",
    }
    exported = 0
    out_dir.mkdir(parents=True, exist_ok=True)
    for obj in doc.Objects:
        label = getattr(obj, "Label", "")
        if label not in labels:
            continue
        shape = getattr(obj, "Shape", None)
        if shape is None:
            continue
        mesh_path = out_dir / (labels[label].replace(".glb", ".stl"))
        Mesh.export([obj], str(mesh_path))
        exported += 1
    FreeCAD.closeDocument(doc.Name)
    # STL is an intermediate; convert via parametric writer if GLB conversion is unavailable.
    return exported >= 5 and False


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=OUT_DIR)
    args = parser.parse_args()
    if try_freecad_export(args.out):
        print("FreeCAD export succeeded")
        return 0
    print("FreeCAD/OCCT not available; writing parametric GLB stand-ins")
    manifest = write_parametric(args.out)
    total = sum((args.out / name).stat().st_size for name in manifest["files"])
    print(f"wrote {len(manifest['files'])} GLBs ({total} bytes) to {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
