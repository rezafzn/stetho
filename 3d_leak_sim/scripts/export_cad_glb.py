#!/usr/bin/env python3
"""Tessellate simulation_3dsetup.FCStd into Tab 1 GLB meshes.

Reads the FreeCAD archive as a ZIP (Document.xml + PartShape BREP files) and
writes triangle meshes in each body's local Z-up frame, metres. Placements stay
in manifest.json so the viewport can instance cans and animate the pneumatic
rod without baking the saved extended stroke.

Backends, in order:
  1. FreeCAD (if importable)
  2. cadquery-ocp / OCP OpenCASCADE (headless)

This script never writes procedural box/cylinder stand-ins.
"""

from __future__ import annotations

import argparse
import json
import math
import struct
import sys
import tempfile
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SIM_ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = SIM_ROOT / "web" / "assets" / "cad"
FCSTD = ROOT / "simulation_3dsetup.FCStd"

LINEAR_DEFLECTION_MM = 0.5
ANGULAR_DEFLECTION_RAD = 0.3
MM_TO_M = 0.001

GREEN = (0.18, 0.62, 0.32, 1.0)
GRAY = (0.62, 0.64, 0.66, 1.0)
YELLOW = (0.86, 0.72, 0.16, 1.0)
DARK = (0.22, 0.23, 0.24, 1.0)

# Body labels in Document.xml → output mesh. Aerosol_in supplies the shared can.
PARTS = (
    {
        "name": "conveyor-belt",
        "source_label": "conveyor-belt",
        "internal_name": "Body",
        "mesh": "conveyor-belt.glb",
        "color": GREEN,
        "parent": None,
    },
    {
        "name": "aerosol-can",
        "source_label": "Aerosol_in",
        "internal_name": "Body006",
        "mesh": "aerosol-can.glb",
        "color": GRAY,
        "parent": None,
    },
    {
        "name": "mic-array",
        "source_label": "mic-array",
        "internal_name": "Body005",
        "mesh": "mic-array.glb",
        "color": DARK,
        "parent": None,
    },
    {
        "name": "pneumatic_1",
        "source_label": "pneumatic_1",
        "internal_name": "Body003",
        "mesh": "pneumatic_1.glb",
        "color": YELLOW,
        "parent": "Part",
    },
    {
        "name": "pneumatic_2",
        "source_label": "pneumatic_2",
        "internal_name": "Body004",
        "mesh": "pneumatic_2.glb",
        "color": GRAY,
        "parent": "Part",
    },
)


def _pad4(data: bytes, fill: bytes = b"\x00") -> bytes:
    pad = (4 - (len(data) % 4)) % 4
    return data + (fill * pad)


def write_glb(
    path: Path,
    positions: list[float],
    normals: list[float],
    indices: list[int],
    color: tuple[float, float, float, float],
) -> dict:
    nvert = len(positions) // 3
    if nvert == 0 or not indices:
        raise RuntimeError(f"{path.name}: empty tessellation")
    use_u32 = nvert > 65535 or max(indices) > 65535
    pos_b = struct.pack("<" + "f" * len(positions), *positions)
    nrm_b = struct.pack("<" + "f" * len(normals), *normals)
    if use_u32:
        idx_b = struct.pack("<" + "I" * len(indices), *indices)
        idx_comp = 5125
    else:
        idx_b = struct.pack("<" + "H" * len(indices), *indices)
        idx_comp = 5123
    blob = pos_b + nrm_b + idx_b
    pos_len = len(pos_b)
    nrm_len = len(nrm_b)
    idx_off = pos_len + nrm_len
    xs = positions[0::3]
    ys = positions[1::3]
    zs = positions[2::3]
    bbox_min = [min(xs), min(ys), min(zs)]
    bbox_max = [max(xs), max(ys), max(zs)]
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
                "min": bbox_min,
                "max": bbox_max,
            },
            {"bufferView": 1, "componentType": 5126, "count": nvert, "type": "VEC3"},
            {"bufferView": 2, "componentType": idx_comp, "count": len(indices), "type": "SCALAR"},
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
        "nodes": [{"mesh": 0, "name": path.stem}],
        "scenes": [{"nodes": [0]}],
        "scene": 0,
    }
    json_bytes = _pad4(json.dumps(gltf, separators=(",", ":")).encode("utf-8"), b" ")
    bin_bytes = _pad4(blob)
    total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
    header = struct.pack("<4sII", b"glTF", 2, total)
    json_chunk = struct.pack("<I4s", len(json_bytes), b"JSON") + json_bytes
    bin_chunk = struct.pack("<I4s", len(bin_bytes), b"BIN\x00") + bin_bytes
    path.write_bytes(header + json_chunk + bin_chunk)
    return {
        "triangle_count": len(indices) // 3,
        "vertex_count": nvert,
        "bbox_min_m": bbox_min,
        "bbox_max_m": bbox_max,
        "index_component_type": idx_comp,
        "bytes": path.stat().st_size,
    }


def _prop_map(obj_el: ET.Element) -> dict[str, ET.Element]:
    props = obj_el.find("Properties")
    if props is None:
        return {}
    return {p.attrib.get("name", ""): p for p in props.findall("Property")}


def _label_of(props: dict[str, ET.Element]) -> str:
    prop = props.get("Label")
    if prop is None:
        return ""
    string = prop.find("String")
    return "" if string is None else string.attrib.get("value", "")


def _placement_of(props: dict[str, ET.Element]) -> dict | None:
    prop = props.get("Placement")
    if prop is None:
        return None
    pl = prop.find("PropertyPlacement")
    if pl is None:
        return None
    return {
        "translation_m": [
            float(pl.attrib["Px"]) * MM_TO_M,
            float(pl.attrib["Py"]) * MM_TO_M,
            float(pl.attrib["Pz"]) * MM_TO_M,
        ],
        "quaternion_xyzw": [
            float(pl.attrib["Q0"]),
            float(pl.attrib["Q1"]),
            float(pl.attrib["Q2"]),
            float(pl.attrib["Q3"]),
        ],
    }


def _shape_file_of(props: dict[str, ET.Element]) -> str | None:
    prop = props.get("Shape")
    if prop is None:
        return None
    part = prop.find("Part")
    if part is None:
        return None
    return part.attrib.get("file")


def parse_fcstd_document(fcstd: Path) -> dict[str, dict]:
    """Return objects keyed by internal name, with label / placement / shape file."""
    with zipfile.ZipFile(fcstd) as zf:
        xml = zf.read("Document.xml")
    root = ET.fromstring(xml)
    object_data = root.find("ObjectData")
    if object_data is None:
        raise RuntimeError("Document.xml is missing ObjectData")
    objects: dict[str, dict] = {}
    for obj in object_data:
        name = obj.attrib.get("name")
        if not name:
            continue
        props = _prop_map(obj)
        objects[name] = {
            "name": name,
            "label": _label_of(props),
            "placement": _placement_of(props),
            "shape_file": _shape_file_of(props),
        }
    return objects


def _face_mesh_from_triangles(
    nodes: list[tuple[float, float, float]],
    triangles: list[tuple[int, int, int]],
) -> tuple[list[float], list[float], list[int]]:
    vnorms = [[0.0, 0.0, 0.0] for _ in nodes]
    for i0, i1, i2 in triangles:
        ax, ay, az = nodes[i0]
        bx, by, bz = nodes[i1]
        cx, cy, cz = nodes[i2]
        ux, uy, uz = bx - ax, by - ay, bz - az
        vx, vy, vz = cx - ax, cy - ay, cz - az
        nx = uy * vz - uz * vy
        ny = uz * vx - ux * vz
        nz = ux * vy - uy * vx
        for idx in (i0, i1, i2):
            vnorms[idx][0] += nx
            vnorms[idx][1] += ny
            vnorms[idx][2] += nz
    positions: list[float] = []
    normals: list[float] = []
    for (x, y, z), (nx, ny, nz) in zip(nodes, vnorms):
        length = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        positions.extend((x, y, z))
        normals.extend((nx / length, ny / length, nz / length))
    indices: list[int] = []
    for i0, i1, i2 in triangles:
        indices.extend((i0, i1, i2))
    return positions, normals, indices


def tessellate_ocp(brp_bytes: bytes) -> tuple[list[float], list[float], list[int]]:
    from OCP.BRep import BRep_Builder, BRep_Tool
    from OCP.BRepMesh import BRepMesh_IncrementalMesh
    from OCP.BRepTools import BRepTools
    from OCP.TopAbs import TopAbs_FACE, TopAbs_REVERSED
    from OCP.TopExp import TopExp_Explorer
    from OCP.TopLoc import TopLoc_Location
    from OCP.TopoDS import TopoDS, TopoDS_Shape

    with tempfile.NamedTemporaryFile(suffix=".brp", delete=False) as tmp:
        tmp.write(brp_bytes)
        tmp_path = tmp.name
    try:
        shape = TopoDS_Shape()
        builder = BRep_Builder()
        if not BRepTools.Read_s(shape, tmp_path, builder) or shape.IsNull():
            raise RuntimeError("OCP failed to read BREP")
    finally:
        Path(tmp_path).unlink(missing_ok=True)

    # Body.Shape includes the FreeCAD Placement as a TopLoc_Location. Strip it
    # so the GLB stays in the body local frame (pneumatic_2 is saved extended).
    local = shape.Located(TopLoc_Location())
    mesher = BRepMesh_IncrementalMesh(
        local, LINEAR_DEFLECTION_MM, False, ANGULAR_DEFLECTION_RAD, True
    )
    mesher.Perform()
    if not mesher.IsDone():
        raise RuntimeError("BRepMesh_IncrementalMesh failed")

    positions: list[float] = []
    normals: list[float] = []
    indices: list[int] = []
    explorer = TopExp_Explorer(local, TopAbs_FACE)
    while explorer.More():
        face = TopoDS.Face(explorer.Current())
        loc = TopLoc_Location()
        triangulation = BRep_Tool.Triangulation_s(face, loc)
        if triangulation is None:
            explorer.Next()
            continue
        trsf = loc.Transformation()
        nodes: list[tuple[float, float, float]] = []
        for i in range(1, triangulation.NbNodes() + 1):
            pnt = triangulation.Node(i)
            pnt.Transform(trsf)
            nodes.append((pnt.X() * MM_TO_M, pnt.Y() * MM_TO_M, pnt.Z() * MM_TO_M))
        reversed_face = face.Orientation() == TopAbs_REVERSED
        triangles: list[tuple[int, int, int]] = []
        for i in range(1, triangulation.NbTriangles() + 1):
            n1, n2, n3 = triangulation.Triangle(i).Get()
            if reversed_face:
                n1, n3 = n3, n1
            triangles.append((n1 - 1, n2 - 1, n3 - 1))
        pos, nrm, idx = _face_mesh_from_triangles(nodes, triangles)
        base = len(positions) // 3
        positions.extend(pos)
        normals.extend(nrm)
        indices.extend(v + base for v in idx)
        explorer.Next()
    if not indices:
        raise RuntimeError("OCP tessellation produced no triangles")
    return positions, normals, indices


def tessellate_freecad_shape(shape) -> tuple[list[float], list[float], list[int]]:
    """Tessellate a FreeCAD Shape after resetting Placement to identity."""
    local = shape.copy()
    local.Placement = local.Placement.__class__()
    points, facets = local.tessellate(LINEAR_DEFLECTION_MM)
    nodes = [(p.x * MM_TO_M, p.y * MM_TO_M, p.z * MM_TO_M) for p in points]
    triangles = [(int(a), int(b), int(c)) for a, b, c in facets]
    return _face_mesh_from_triangles(nodes, triangles)


def try_freecad_shapes(fcstd: Path) -> dict[str, tuple[list[float], list[float], list[int]]] | None:
    try:
        import FreeCAD  # type: ignore
    except Exception:
        return None
    doc = FreeCAD.openDocument(str(fcstd))
    try:
        by_label = {getattr(obj, "Label", ""): obj for obj in doc.Objects}
        meshes = {}
        for part in PARTS:
            obj = by_label.get(part["source_label"])
            if obj is None or not hasattr(obj, "Shape"):
                raise RuntimeError(f"FreeCAD document missing {part['source_label']}")
            meshes[part["name"]] = tessellate_freecad_shape(obj.Shape)
        return meshes
    finally:
        FreeCAD.closeDocument(doc.Name)


def tessellate_from_archive(fcstd: Path, objects: dict[str, dict]) -> dict[str, tuple[list[float], list[float], list[int]]]:
    meshes = {}
    with zipfile.ZipFile(fcstd) as zf:
        for part in PARTS:
            internal = part["internal_name"]
            rec = objects.get(internal)
            if rec is None or not rec.get("shape_file"):
                raise RuntimeError(f"FCStd missing shape for {internal} ({part['source_label']})")
            brp = zf.read(rec["shape_file"])
            meshes[part["name"]] = tessellate_ocp(brp)
    return meshes


def _compose_parent_placement(objects: dict[str, dict], part: dict) -> dict:
    body = objects[part["internal_name"]]
    body_pl = body["placement"] or {
        "translation_m": [0.0, 0.0, 0.0],
        "quaternion_xyzw": [0.0, 0.0, 0.0, 1.0],
    }
    parent_name = part["parent"]
    if not parent_name:
        return {
            "translation_m": list(body_pl["translation_m"]),
            "quaternion_xyzw": list(body_pl["quaternion_xyzw"]),
            "parent": None,
            "local_translation_m": list(body_pl["translation_m"]),
            "local_quaternion_xyzw": list(body_pl["quaternion_xyzw"]),
        }
    parent = objects[parent_name]
    parent_pl = parent["placement"]
    if parent_pl is None:
        raise RuntimeError(f"parent {parent_name} has no Placement")
    # Child bodies of Part use identity rotation. Translation is in the parent frame.
    # Runtime animation overrides pneumatic_2 local Y with VarSet.pnemOn.
    local_t = list(body_pl["translation_m"])
    if part["name"] == "pneumatic_2":
        # Saved CAD pose is the extended stroke (pnemOn = -75 mm). Export/runtime
        # rest pose is retracted: local Y = 0.
        local_t = [0.0, 0.0, 0.0]
    world_t = _apply_placement(parent_pl, local_t)
    return {
        "translation_m": world_t,
        "quaternion_xyzw": list(parent_pl["quaternion_xyzw"]),
        "parent": parent_name,
        "parent_translation_m": list(parent_pl["translation_m"]),
        "parent_quaternion_xyzw": list(parent_pl["quaternion_xyzw"]),
        "local_translation_m": local_t,
        "local_quaternion_xyzw": list(body_pl["quaternion_xyzw"]),
        "saved_local_translation_m": list(body_pl["translation_m"]),
    }


def _quat_rotate(q: list[float], v: list[float]) -> list[float]:
    x, y, z, w = q
    vx, vy, vz = v
    # t = 2 * cross(q.xyz, v)
    tx = 2.0 * (y * vz - z * vy)
    ty = 2.0 * (z * vx - x * vz)
    tz = 2.0 * (x * vy - y * vx)
    # v + w * t + cross(q.xyz, t)
    return [
        vx + w * tx + (y * tz - z * ty),
        vy + w * ty + (z * tx - x * tz),
        vz + w * tz + (x * ty - y * tx),
    ]


def _apply_placement(placement: dict, local_xyz: list[float]) -> list[float]:
    rotated = _quat_rotate(placement["quaternion_xyzw"], local_xyz)
    t = placement["translation_m"]
    return [rotated[0] + t[0], rotated[1] + t[1], rotated[2] + t[2]]


def export_freecad_glb(fcstd: Path, out_dir: Path) -> dict:
    if not fcstd.is_file():
        raise FileNotFoundError(f"CAD source missing: {fcstd}")
    objects = parse_fcstd_document(fcstd)
    meshes = try_freecad_shapes(fcstd)
    backend = "freecad"
    if meshes is None:
        try:
            meshes = tessellate_from_archive(fcstd, objects)
            backend = "ocp"
        except ImportError as exc:
            raise RuntimeError(
                "Neither FreeCAD nor OCP (cadquery-ocp) is available to tessellate "
                f"{fcstd.name}"
            ) from exc

    out_dir.mkdir(parents=True, exist_ok=True)
    nodes = []
    files = []
    total_bytes = 0
    total_tris = 0
    for part in PARTS:
        positions, normals, indices = meshes[part["name"]]
        mesh_path = out_dir / part["mesh"]
        stats = write_glb(mesh_path, positions, normals, indices, part["color"])
        placement = _compose_parent_placement(objects, part)
        node = {
            "name": part["name"],
            "source_label": part["source_label"],
            "internal_name": part["internal_name"],
            "mesh": part["mesh"],
            "translation_m": placement["translation_m"],
            "quaternion_xyzw": placement["quaternion_xyzw"],
            "scale": [1.0, 1.0, 1.0],
            "frame": "body_local_z_up",
            "triangle_count": stats["triangle_count"],
            "vertex_count": stats["vertex_count"],
            "bbox_min_m": stats["bbox_min_m"],
            "bbox_max_m": stats["bbox_max_m"],
            "pivot": "body_origin",
        }
        node.update({k: v for k, v in placement.items() if k not in ("translation_m", "quaternion_xyzw")})
        if part["name"] == "aerosol-can":
            node["instance_quaternion_xyzw"] = list(
                objects["Body006"]["placement"]["quaternion_xyzw"]
            )
            node["instance_axis_z_m"] = objects["Body006"]["placement"]["translation_m"][2]
            node["note"] = (
                "Shared can mesh in Aerosol_in local frame. Runtime applies +90 deg "
                "about X and the live can pose (Y travel, X reject)."
            )
        if part["name"] == "pneumatic_2":
            node["stroke"] = {
                "variable": "VarSet.pnemOn",
                "retracted_mm": 0.0,
                "extended_mm": -75.0,
                "saved_cad_mm": objects["Body004"]["placement"]["translation_m"][1] * 1000.0,
                "world_axis": "+X",
            }
            node["note"] = (
                "Rod mesh is local and un-stroked. Do not bake the saved pnemOn=-75 mm "
                "pose; the viewport slides local Y, which maps to world +X."
            )
        if part["name"] == "mic-array":
            node["facing_local"] = [0.0, 0.0, -1.0]
            node["facing_world"] = [-1.0, 0.0, 0.0]
        nodes.append(node)
        files.append(part["mesh"])
        total_bytes += stats["bytes"]
        total_tris += stats["triangle_count"]

    # Drop any leftover parametric stand-in meshes from earlier exports.
    for stale in out_dir.glob("*.glb"):
        if stale.name not in files:
            stale.unlink()

    manifest = {
        "units": "m",
        "frame": "body_local_z_up",
        "source": "freecad",
        "source_file": "simulation_3dsetup.FCStd",
        "tessellation_backend": backend,
        "chord_dev_mm": LINEAR_DEFLECTION_MM,
        "angular_deflection_rad": ANGULAR_DEFLECTION_RAD,
        "renderer_mapping": "(x, y, z)_FC -> (x, z, -y)_Three",
        "triangle_count": total_tris,
        "bytes": total_bytes,
        "nodes": nodes,
        "files": files,
        "note": (
            "Meshes are tessellated OpenCASCADE B-Rep from simulation_3dsetup.FCStd, "
            "body-local millimetres converted to metres. Apply Document.xml placements "
            "at load; convert Z-up to Three.js Y-up with a -90 deg X rotation."
        ),
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=OUT_DIR)
    parser.add_argument("--fcstd", type=Path, default=FCSTD)
    args = parser.parse_args()
    manifest = export_freecad_glb(args.fcstd, args.out)
    print(
        f"FreeCAD export succeeded via {manifest['tessellation_backend']}: "
        f"{len(manifest['files'])} GLBs, {manifest['triangle_count']} triangles, "
        f"{manifest['bytes']} bytes -> {args.out}"
    )
    for node in manifest["nodes"]:
        print(
            f"  {node['mesh']}: {node['triangle_count']} tris, "
            f"bbox {node['bbox_min_m']} .. {node['bbox_max_m']}"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
