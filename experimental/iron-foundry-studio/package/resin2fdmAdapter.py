"""Thin headless Blender adapter for the official Resin2FDM Advanced scripting API.

Invoked by Iron Foundry Studio's node runner inside an isolated Blender
environment (--background --factory-startup --disable-autoexec). Uses only
official Resin2FDM.scripting operators; does not reimplement geometry algorithms.
"""

import addon_utils
import argparse
import hashlib
import json
import math
import struct
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector


def stage(msg: str) -> None:
    print(f"[STAGE] {msg}", flush=True)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def world_bounds(obj: bpy.types.Object):
    corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    xs = [c.x for c in corners]
    ys = [c.y for c in corners]
    zs = [c.z for c in corners]
    return [[float(min(xs)), float(min(ys)), float(min(zs))],
            [float(max(xs)), float(max(ys)), float(max(zs))]]


def deterministic_parts():
    meshes = [ob for ob in bpy.context.scene.objects if ob.type == "MESH" and ob.data and len(ob.data.polygons) > 0]
    def key(ob):
        lo, _ = world_bounds(ob)
        return (-len(ob.data.polygons), round(lo[0], 3), round(lo[1], 3), round(lo[2], 3), ob.name)
    return sorted(meshes, key=key)


def extract_preview_tris(objs, stride: int = 1):
    coords = []
    lo = [math.inf, math.inf, math.inf]
    hi = [-math.inf, -math.inf, -math.inf]
    total_faces = 0
    for ob in objs:
        mesh = ob.data
        mesh.calc_loop_triangles()
        n = len(mesh.loop_triangles)
        total_faces += n
        if n == 0:
            continue
        v_co = np.empty(len(mesh.vertices) * 3, dtype=np.float32)
        mesh.vertices.foreach_get("co", v_co)
        v_co = v_co.reshape(-1, 3)
        # Apply world transform if non-identity
        if ob.matrix_world != Matrix.Identity(4):
            mat = np.array(ob.matrix_world, dtype=np.float32)
            v_co = v_co @ mat[:3, :3].T + mat[:3, 3]
        lo = [min(lo[i], float(v_co[:, i].min())) for i in range(3)]
        hi = [max(hi[i], float(v_co[:, i].max())) for i in range(3)]
        idx = np.empty(n * 3, dtype=np.int32)
        mesh.loop_triangles.foreach_get("vertices", idx)
        tri_verts = v_co[idx.reshape(-1, 3)]
        if stride > 1 and len(tri_verts) > stride:
            tri_verts = tri_verts[::stride]
        coords.append(np.round(tri_verts.ravel(), 3).tolist())
    flat = []
    for c in coords:
        flat.extend(c)
    if total_faces == 0:
        lo = [0.0, 0.0, 0.0]
        hi = [0.0, 0.0, 0.0]
    return total_faces, [lo, hi], flat


def export_objects_stl(objs, dest: Path) -> int:
    bpy.ops.object.select_all(action="DESELECT")
    valid = [ob for ob in objs if ob and ob.type == "MESH" and ob.data and len(ob.data.polygons) > 0]
    if not valid:
        raise RuntimeError(f"No valid mesh objects to export for {dest.name}")
    # Bake world transforms into mesh data on temporary copies so original scene stays clean
    copies = []
    for ob in valid:
        copy = ob.copy()
        copy.data = ob.data.copy()
        bpy.context.scene.collection.objects.link(copy)
        if copy.matrix_world != Matrix.Identity(4):
            copy.data.transform(copy.matrix_world)
            copy.matrix_world = Matrix.Identity(4)
        copies.append(copy)
    bpy.ops.object.select_all(action="DESELECT")
    for c in copies:
        c.select_set(True)
    bpy.context.view_layer.objects.active = copies[0]
    if len(copies) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    faces = len(joined.data.polygons)
    bpy.ops.wm.stl_export(filepath=str(dest), export_selected_objects=True)
    bpy.data.objects.remove(joined, do_unlink=True)
    data = dest.read_bytes()
    n = struct.unpack_from("<I", data, 80)[0]
    if n == 0 or len(data) != 84 + 50 * n:
        raise RuntimeError(f"Exported STL {dest.name} is malformed")
    return n


def enable_official_addon():
    stage("Loading official Resin2FDM Advanced addon.")
    mod = addon_utils.enable("Resin2FDM", default_set=False, persistent=False)
    if mod is None:
        raise RuntimeError("Could not enable Resin2FDM Advanced in isolated Blender.")
    from Resin2FDM.feature_flags import features
    features._ensure_imports_attempted()
    if not features.tip_detection_available or not features.auto_select_available:
        raise RuntimeError("Resin2FDM Lite detected. Resin2FDM Advanced is required.")
    return mod


def run_inspect(source_path: Path, out_dir: Path, sensitivity: float):
    from Resin2FDM import scripting

    stage("Preparing scene and importing STL.")
    if not scripting.prepare_scene():
        raise RuntimeError("Resin2FDM failed to prepare scene.")
    if not scripting.import_model(str(source_path)):
        raise RuntimeError("Resin2FDM failed to import STL.")

    stage("Splitting loose parts.")
    if not scripting.split_model():
        raise RuntimeError("Resin2FDM failed to split loose parts.")

    parts = deterministic_parts()
    if len(parts) < 2:
        raise RuntimeError(
            "This STL has only 1 loose part (welded or unsupported). "
            "Make resin model printable requires a pre-supported miniature with separate support parts."
        )

    stage("Auto-detecting miniature vs supports.")
    if not scripting.select_miniature_parts(sensitivity=sensitivity):
        bpy.ops.object.select_all(action="DESELECT")
    selected_set = {ob.name for ob in bpy.context.selected_objects}


    total_faces = sum(len(ob.data.polygons) for ob in parts)
    stride = max(1, math.ceil(total_faces / 90_000))

    # Keep top 24 largest parts + all miniature-selected parts individually tappable
    individual_indices = set(range(min(24, len(parts))))
    for idx, ob in enumerate(parts):
        if ob.name in selected_set:
            individual_indices.add(idx)

    preview_parts = []
    bulk_objs = []
    mini_count = 0
    sup_count = 0
    for idx, ob in enumerate(parts):
        role = "miniature" if ob.name in selected_set else "supports"
        if role == "miniature":
            mini_count += 1
        else:
            sup_count += 1
        if idx in individual_indices:
            faces, bounds, preview = extract_preview_tris([ob], stride=stride)
            preview_parts.append({
                "id": f"part-{idx}",
                "partIndex": idx,
                "name": ob.name,
                "faces": faces,
                "role": role,
                "bounds": bounds,
                "preview": preview,
                "signature": [faces, round(bounds[0][0], 2), round(bounds[0][1], 2), round(bounds[0][2], 2)],
            })
        else:
            bulk_objs.append(ob)

    if bulk_objs:
        faces, bounds, preview = extract_preview_tris(bulk_objs, stride=stride)
        preview_parts.append({
            "id": "supports-bulk",
            "partIndex": -1,
            "name": f"{len(bulk_objs)} support fragments",
            "faces": faces,
            "role": "supports",
            "bounds": bounds,
            "preview": preview,
            "locked": True,
        })

    out = {
        "sourceSHA256": sha256_file(source_path),
        "partCount": len(parts),
        "totalFaces": total_faces,
        "miniatureParts": mini_count,
        "supportParts": sup_count,
        "sensitivity": sensitivity,
        "parts": preview_parts,
    }
    (out_dir / "inspect.json").write_text(json.dumps(out), encoding="utf-8")
    stage("Preview ready.")


def run_convert(source_path: Path, out_dir: Path, cfg: dict):
    from Resin2FDM import scripting

    sensitivity = float(cfg.get("autoSelectSensitivity", 50.0))
    support_thickness = cfg.get("supportThickness", None)
    tips_thickness = cfg.get("tipsThickness", None)
    run_tip_detection = bool(cfg.get("runTipDetection", True))
    run_mesh_repair = bool(cfg.get("runMeshRepair", False))
    selected_indices = cfg.get("selectedMiniatureIndices", None)

    stage("Preparing scene and importing STL.")
    if not scripting.prepare_scene():
        raise RuntimeError("Resin2FDM failed to prepare scene.")
    if not scripting.import_model(str(source_path)):
        raise RuntimeError("Resin2FDM failed to import STL.")

    stage("Splitting loose parts.")
    if not scripting.split_model():
        raise RuntimeError("Resin2FDM failed to split loose parts.")

    parts = deterministic_parts()
    if len(parts) < 2:
        raise RuntimeError(
            "This STL has only 1 loose part (welded or unsupported). "
            "No conversion was performed."
        )

    # Record miniature part names before tip detection alters support objects
    if (not isinstance(selected_indices, list) or not selected_indices or
            any(type(i) is not int or i < 0 or i >= len(parts) for i in selected_indices) or
            len(set(selected_indices)) != len(selected_indices) or len(selected_indices) >= len(parts)):
        raise RuntimeError("Confirm distinct miniature and support parts before conversion.")
    custom_mini_names = {parts[i].name for i in selected_indices}

    if run_tip_detection:
        stage("Detecting and assigning support tips.")
        scripting.detect_and_assign_tips()

    stage("Assigning miniature and supports.")
    bpy.ops.object.select_all(action="DESELECT")
    matched = set()
    for ob in bpy.context.scene.objects:
        if ob.type == "MESH" and ob.name in custom_mini_names:
            ob.select_set(True)
            matched.add(ob.name)
    if matched != custom_mini_names:
        raise RuntimeError("The confirmed miniature parts did not match. Nothing was saved.")

    if not scripting.assign_miniature():
        raise RuntimeError("Resin2FDM failed to assign MINIATURE and SUPPORTS.")

    if "MINIATURE" not in bpy.context.scene.objects:
        raise RuntimeError("MINIATURE object was not created.")
    if "SUPPORTS" not in bpy.context.scene.objects and "BASE" not in bpy.context.scene.objects:
        raise RuntimeError("No SUPPORTS or BASE objects remain after assigning miniature.")

    if run_mesh_repair:
        stage("Repairing miniature mesh (manifold).")
        scripting.make_manifold(skip_support_repair=True)

    if "SUPPORTS" in bpy.context.scene.objects:
        stage("Thickening support beams.")
        scripting.thicken_supports(support_thickness)
        scripting.apply_thickness()

    tips_count = 0
    if run_tip_detection and "SUPPORT_TIPS" in bpy.context.scene.objects:
        tips_obj = bpy.context.scene.objects["SUPPORT_TIPS"]
        tips_count = len(tips_obj.data.polygons)
        stage("Thickening support tips.")
        scripting.thicken_tips(tips_thickness)
        scripting.apply_tips_thickness()

    stage("Exporting aligned miniature and supports.")
    mini_obj = bpy.context.scene.objects.get("MINIATURE")
    sup_objs = [
        bpy.context.scene.objects[n]
        for n in ("BASE", "SUPPORTS", "SUPPORT_TIPS")
        if n in bpy.context.scene.objects
    ]
    mini_stl = out_dir / "miniature.stl"
    sup_stl = out_dir / "supports.stl"
    mini_faces = export_objects_stl([mini_obj], mini_stl)
    sup_faces = export_objects_stl(sup_objs, sup_stl)

    receipt = {
        "sourceSHA256": sha256_file(source_path),
        "miniatureSHA256": sha256_file(mini_stl),
        "supportsSHA256": sha256_file(sup_stl),
        "miniatureFaces": mini_faces,
        "supportsFaces": sup_faces,
        "tipsFaces": tips_count,
        "partCount": len(parts),
        "addon": "Resin2FDM Advanced",
        "autoSelectSensitivity": sensitivity,
        "supportThickness": support_thickness,
        "tipsThickness": tips_thickness,
        "runTipDetection": run_tip_detection,
        "runMeshRepair": run_mesh_repair,
    }
    (out_dir / "receipt.json").write_text(json.dumps(receipt, indent=2), encoding="utf-8")
    stage("Blender conversion complete.")


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--mode", choices=["inspect", "convert"], required=True)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--config", type=Path, default=None)
    args = parser.parse_args(argv)

    args.out.mkdir(parents=True, exist_ok=True)
    enable_official_addon()
    cfg = json.loads(args.config.read_text("utf-8")) if args.config and args.config.exists() else {}

    if args.mode == "inspect":
        run_inspect(args.source, args.out, float(cfg.get("autoSelectSensitivity", 50.0)))
    else:
        run_convert(args.source, args.out, cfg)


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as exc:
        message = str(exc)
        if message.startswith("This STL has only 1 loose part"):
            print("[IFS_ERROR] fused-input", flush=True)
        elif message.startswith(("Confirm distinct miniature", "The confirmed miniature parts")):
            print("[IFS_ERROR] classification", flush=True)
        elif message.startswith("Repair would change"):
            print("[IFS_ERROR] preserve-miniature", flush=True)
        raise
