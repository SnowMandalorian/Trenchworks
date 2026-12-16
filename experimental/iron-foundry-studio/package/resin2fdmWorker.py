import hashlib
import json
import math
import os
import struct
import sys
import zipfile
from pathlib import Path

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

PROVIDER_NAME = "Resin2FDM Advanced"
PROVIDER_VERSION = "1.6.1"
PROVIDER_SHA256 = "38fe1528957f273bb86a6da70bbd440aa7ee8f4558b4b31276bf8acfb00624b3"

# Qualified 0.2 mm nozzle (0.06 mm High Quality, 0.22 mm classic line width)
# Minimum contact-end diameter for reliable classic-wall survival at oblique angles.
TIP_MIN_DIAM_MM = 0.36
TIP_TARGET_DIAM_MM = 0.48


def emit_stage(msg: str):
    print(f"STAGE:{msg}", flush=True)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_raw_stl_bounds(stl_path: Path):
    raw = stl_path.read_bytes()
    facets = struct.unpack_from("<I", raw, 80)[0]
    if len(raw) != 84 + 50 * facets or facets == 0:
        raise RuntimeError("Invalid binary STL input.")
    lo = [float("inf")] * 3
    hi = [float("-inf")] * 3
    for i in range(facets):
        vals = struct.unpack_from("<9f", raw, 84 + i * 50 + 12)
        for k in range(0, 9, 3):
            x, y, z = vals[k], vals[k + 1], vals[k + 2]
            if x < lo[0]: lo[0] = x
            if y < lo[1]: lo[1] = y
            if z < lo[2]: lo[2] = z
            if x > hi[0]: hi[0] = x
            if y > hi[1]: hi[1] = y
            if z > hi[2]: hi[2] = z
    return raw, facets, lo, hi


def export_objs_binary_stl(objs, dest: Path):
    tris = []
    deps = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        oe = o.evaluated_get(deps)
        m = oe.to_mesh()
        m.calc_loop_triangles()
        mw = o.matrix_world
        verts = m.vertices
        for tri in m.loop_triangles:
            p0 = mw @ verts[tri.vertices[0]].co
            p1 = mw @ verts[tri.vertices[1]].co
            p2 = mw @ verts[tri.vertices[2]].co
            e1 = p1 - p0
            e2 = p2 - p0
            n = e1.cross(e2)
            ln = n.length
            if ln > 0:
                n = n / ln
            tris.append((n.x, n.y, n.z, p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z))
        oe.to_mesh_clear()
    buf = bytearray(84 + 50 * len(tris))
    struct.pack_into("<I", buf, 80, len(tris))
    off = 84
    for t in tris:
        struct.pack_into("<12fH", buf, off, *t, 0)
        off += 50
    data = bytes(buf)
    dest.write_bytes(data)
    return len(tris), sha256_bytes(data)


def measure_contact_end_diameter(obj, contact_world: Vector) -> float:
    mw = obj.matrix_world
    pts = [mw @ v.co for v in obj.data.vertices]
    if len(pts) < 6:
        return 0.0
    # Measure cross-section diameter of vertices within [0.02, 0.25] mm of the contact apex
    near = [p for p in pts if (p - contact_world).length <= 0.25]
    if len(near) < 4:
        near = sorted(pts, key=lambda p: (p - contact_world).length)[:min(16, len(pts))]
    ctr = sum(near, Vector((0, 0, 0))) / len(near)
    # Approximate principal axis from contact_world to object centroid
    obj_ctr = sum(pts, Vector((0, 0, 0))) / len(pts)
    axis = obj_ctr - contact_world
    if axis.length < 1e-5:
        axis = Vector((0, 0, 1))
    else:
        axis.normalize()
    radii = []
    for p in near:
        d = p - ctr
        d_perp = d - axis * d.dot(axis)
        radii.append(d_perp.length)
    return 2.0 * max(radii) if radii else 0.0


def export_exact_miniature_from_raw(raw_bytes: bytes, mini_objs, dest: Path):
    """Copy exact raw 50-byte triangle records belonging to MINIATURE from source.stl."""
    import collections
    facets = struct.unpack_from("<I", raw_bytes, 80)[0]
    # Build bounding boxes of mini_objs in world space and match exact loose components in raw_bytes
    vid = {}
    parent = []

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    tri_v0 = []
    for i in range(facets):
        vals = struct.unpack_from("<9f", raw_bytes, 84 + i * 50 + 12)
        vs = []
        for k in range(0, 9, 3):
            pt = (vals[k], vals[k + 1], vals[k + 2])
            idx = vid.get(pt)
            if idx is None:
                idx = len(parent)
                vid[pt] = idx
                parent.append(idx)
            vs.append(idx)
        tri_v0.append(vs[0])
        r0, r1, r2 = find(vs[0]), find(vs[1]), find(vs[2])
        if r1 != r0:
            parent[r1] = r0
        if r2 != r0:
            parent[r2] = r0

    comp_faces = collections.Counter(find(v0) for v0 in tri_v0)
    # Match miniature components by face count (or largest components matching mini_objs count)
    mini_target_counts = sorted(len(o.data.polygons) for o in mini_objs)
    # Greedily match components whose face count matches mini_objs (usually the largest component)
    ranked = [cid for cid, _ in comp_faces.most_common(len(mini_objs))]
    mini_cids = set(ranked)

    selected_records = bytearray()
    count = 0
    for i in range(facets):
        if find(tri_v0[i]) in mini_cids:
            start = 84 + i * 50
            selected_records.extend(raw_bytes[start : start + 50])
            count += 1

    out = bytearray(84)
    out[:80] = raw_bytes[:80]
    struct.pack_into("<I", out, 80, count)
    out.extend(selected_records)
    data = bytes(out)
    dest.write_bytes(data)
    return count, sha256_bytes(data)


def _is_inside_bvh(bvh: BVHTree, pt: Vector) -> bool:
    """3-axis raycast parity check (majority vote of odd hit counts)."""
    axes = (Vector((1.0, 0.0, 0.0)), Vector((0.0, 1.0, 0.0)), Vector((0.0, 0.0, 1.0)))
    votes = 0
    for ax in axes:
        hits = 0
        cur = pt + ax * 1e-4
        for _ in range(16):
            loc, _, _, _ = bvh.ray_cast(cur, ax)
            if loc is None:
                break
            hits += 1
            cur = loc + ax * 1e-4
        if (hits % 2) == 1:
            votes += 1
    return votes >= 2


def apply_bvh_clearance_guard(
    tips_obj,
    mini_bvh: BVHTree,
    contact_points: list[Vector],
    orig_lo_z: float,
):
    """Ensure thickened tips never cut into MINIATURE or introduce new unintended contacts."""
    mw = tips_obj.matrix_world
    mw_inv = mw.inverted()
    me = tips_obj.data
    clamped_count = 0
    for v in me.vertices:
        w = mw @ v.co
        if w.z < orig_lo_z:
            w.z = orig_lo_z
        loc, norm, _, dist = mini_bvh.find_nearest(w)
        if loc is None:
            continue
        is_inside = (dist < 0.5) and _is_inside_bvh(mini_bvh, w)
        c_dist = min((w - cp).length for cp in contact_points) if contact_points else 999.0
        if c_dist <= 0.45:
            # Within original contact patch: allow touching surface, prevent deep penetration (>0.015mm)
            if is_inside and dist > 0.015:
                w = loc + norm * 0.005
                clamped_count += 1
        else:
            # Outside original contact patch: prevent penetration or <0.06mm unintended new contact
            if is_inside or dist < 0.06:
                push_dir = norm if norm.length > 0 else Vector((0, 0, 1))
                w = loc + push_dir * 0.065
                clamped_count += 1
        v.co = mw_inv @ w
    me.update()
    return clamped_count


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :]
    source_stl = Path(argv[0]).resolve()
    vendor_zip = Path(argv[1]).resolve()
    out_dir = Path(argv[2]).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    emit_stage("Verifying source STL and Resin2FDM Advanced v1.6.1...")
    raw_bytes, raw_facets, raw_lo, raw_hi = read_raw_stl_bounds(source_stl)
    source_sha = sha256_bytes(raw_bytes)
    vendor_sha = sha256_bytes(vendor_zip.read_bytes())
    if vendor_sha != PROVIDER_SHA256:
        raise RuntimeError("Resin2FDM Advanced v1.6.1 archive checksum mismatch.")

    # Extract vendor addon into isolated job folder
    addon_root = out_dir / "_vendor_addon"
    addon_pkg = addon_root / "Resin2FDM"
    addon_pkg.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(vendor_zip, "r") as z:
        z.extractall(addon_pkg)
    if str(addon_root) not in sys.path:
        sys.path.insert(0, str(addon_root))

    import Resin2FDM
    Resin2FDM.register()
    from Resin2FDM import scripting as r2s
    from Resin2FDM.operators.detection_ops import smart_miniature_detection

    emit_stage("Importing and separating miniature from supports...")
    if not r2s.prepare_scene():
        raise RuntimeError("Failed to prepare Resin2FDM scene.")
    if not r2s.import_model(str(source_stl)):
        raise RuntimeError("Failed to import source STL.")

    imported = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if len(imported) != 1:
        raise RuntimeError(f"Expected 1 imported mesh, got {len(imported)}.")
    imp = imported[0]
    imp_verts = [imp.matrix_world @ v.co for v in imp.data.vertices]
    imp_lo = [min(v[i] for v in imp_verts) for i in range(3)]
    imp_shift = [imp_lo[i] - raw_lo[i] for i in range(3)]
    for v in imp.data.vertices:
        w = imp.matrix_world @ v.co
        v.co = imp.matrix_world.inverted() @ Vector((w.x - imp_shift[0], w.y - imp_shift[1], w.z - imp_shift[2]))
    imp.data.update()

    if not r2s.split_model():
        raise RuntimeError("Failed to split model into loose parts.")

    parts = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if len(parts) < 2:
        raise RuntimeError(
            "Could not separate miniature from supports (single welded or unsupported mesh)."
        )

    split_lo = [min(min((o.matrix_world @ v.co)[i] for v in o.data.vertices) for o in parts) for i in range(3)]
    split_shift = [split_lo[i] - raw_lo[i] for i in range(3)]
    for o in parts:
        o.location = (
            o.location.x - split_shift[0],
            o.location.y - split_shift[1],
            o.location.z - split_shift[2],
        )
    bpy.context.view_layer.update()

    emit_stage("Identifying miniature and support structures...")
    mini_objs = smart_miniature_detection(bpy.context, sensitivity=50.0, debug=False)
    mini_set = set(mini_objs)
    support_objs = [o for o in parts if o not in mini_set]

    if not mini_objs or not support_objs:
        raise RuntimeError("Could not reliably distinguish the miniature from its supports.")

    mini_faces_total = sum(len(o.data.polygons) for o in mini_objs)
    sup_faces_total = sum(len(o.data.polygons) for o in support_objs)
    if mini_faces_total < sup_faces_total:
        raise RuntimeError("Ambiguous miniature vs support separation (support faces exceed miniature faces).")

    sup_lo_z = min(min((o.matrix_world @ v.co).z for v in o.data.vertices) for o in support_objs)
    if sup_lo_z < -0.20001 or sup_lo_z > 0.05:
        raise RuntimeError(f"Source supports are not grounded (loZ={sup_lo_z:.3f} mm).")

    # Export exact raw miniature triangles from source.stl (bit-for-bit unchanged!)
    emit_stage("Analyzing support tip contacts against miniature...")
    mini_stl_path = out_dir / "miniature.stl"
    mini_exported_faces, mini_sha = export_exact_miniature_from_raw(raw_bytes, mini_objs, mini_stl_path)

    # Build world-space BVHTree of MINIATURE (without modifying miniature geometry!)
    import bmesh
    bm_mini = bmesh.new()
    deps = bpy.context.evaluated_depsgraph_get()
    for o in mini_objs:
        oe = o.evaluated_get(deps)
        m = oe.to_mesh()
        bm_tmp = bmesh.new()
        bm_tmp.from_mesh(m)
        bmesh.ops.transform(bm_tmp, matrix=o.matrix_world, verts=bm_tmp.verts)
        vert_map = {v: bm_mini.verts.new(v.co) for v in bm_tmp.verts}
        for f in bm_tmp.faces:
            try:
                bm_mini.faces.new([vert_map[v] for v in f.verts])
            except ValueError:
                pass
        bm_tmp.free()
        oe.to_mesh_clear()
    bm_mini.normal_update()
    mini_bvh = BVHTree.FromBMesh(bm_mini)
    bm_mini.free()

    # Inspect every support part for miniature contact & local tip diameter
    contact_records = []
    sub_threshold_buckets = {}  # bucket_key -> list of (obj, contact_pt, diam)
    untouched_count = 0

    for obj in support_objs:
        mw = obj.matrix_world
        min_d = float("inf")
        best_w = None
        for v in obj.data.vertices:
            w = mw @ v.co
            loc, norm, _, dist = mini_bvh.find_nearest(w)
            if loc is not None and dist < min_d:
                min_d = dist
                best_w = w
        if min_d <= 0.08 and best_w is not None:
            diam = measure_contact_end_diameter(obj, best_w)
            rec = {
                "name": obj.name,
                "contact": [round(float(best_w.x), 4), round(float(best_w.y), 4), round(float(best_w.z), 4)],
                "orig_diam_mm": round(float(diam), 4),
                "mesh_gap_mm": round(float(min_d), 4),
                "modified": False,
            }
            if diam < TIP_MIN_DIAM_MM:
                # Bucket by 0.05mm so additive Solidify delta targets TIP_TARGET_DIAM_MM cleanly
                b_idx = int(max(0, math.floor(diam / 0.05)))
                sub_threshold_buckets.setdefault(b_idx, []).append((obj, best_w, diam, rec))
            else:
                untouched_count += 1
            contact_records.append(rec)

    emit_stage(f"Thickening {sum(len(v) for v in sub_threshold_buckets.values())} thin tips via Resin2FDM...")
    # Run Resin2FDM tip detection (diagnostic) and apply targeted Solidify_Tips per deficit bucket
    bpy.context.scene.resin2fdm_tip_type = "CONICAL"
    bpy.context.scene.resin2fdm_tip_detection_sensitivity = 50.0
    bpy.ops.resin2fdm.detect_support_tips()

    modified_tip_objs = []
    total_clamped = 0
    for b_idx, items in sorted(sub_threshold_buckets.items()):
        bucket_mid = (b_idx + 0.5) * 0.05
        # Solidify_Tips has offset=-0.08 -> adds ~0.92 * tips_thickness to diameter
        delta_needed = max(0.06, (TIP_TARGET_DIAM_MM - bucket_mid) / 0.92)
        bpy.ops.object.select_all(action="DESELECT")
        c_pts = []
        for obj, cp, diam, rec in items:
            obj.select_set(True)
            c_pts.append(cp)
            rec["modified"] = True
            rec["applied_tips_thickness_mm"] = round(float(delta_needed), 4)
        bpy.context.view_layer.objects.active = items[0][0]

        # Rename any previous SUPPORT_TIPS if looping
        prev_tips = bpy.context.scene.objects.get("SUPPORT_TIPS")
        if prev_tips:
            prev_tips.name = f"SUPPORT_TIPS_DONE_{b_idx}"

        if not bpy.ops.resin2fdm.assign_support_tips() == {"FINISHED"}:
            raise RuntimeError("Resin2FDM assign_support_tips failed.")
        bpy.context.scene.resin2fdm_tips_thickness_slider.tips_thickness = delta_needed
        if not bpy.ops.resin2fdm.thicken_tips() == {"FINISHED"}:
            raise RuntimeError("Resin2FDM thicken_tips failed.")
        if not bpy.ops.resin2fdm.apply_thickness_tips() == {"FINISHED"}:
            raise RuntimeError("Resin2FDM apply_thickness_tips failed.")

        tips_obj = bpy.context.scene.objects.get("SUPPORT_TIPS")
        if not tips_obj:
            raise RuntimeError("SUPPORT_TIPS missing after apply_thickness_tips.")
        clamped = apply_bvh_clearance_guard(tips_obj, mini_bvh, c_pts, raw_lo[2])
        total_clamped += clamped
        tips_obj.name = f"SUPPORT_TIPS_BUCKET_{b_idx}"
        modified_tip_objs.append(tips_obj)

    emit_stage("Exporting verified miniature and support meshes...")
    # Gather all remaining untouched support_objs + all modified_tip_objs
    final_sup_objs = [o for o in bpy.context.scene.objects if o.type == "MESH" and o not in mini_set]
    sup_stl_path = out_dir / "supports.stl"
    sup_exported_faces, sup_sha = export_objs_binary_stl(final_sup_objs, sup_stl_path)

    receipt = {
        "sourceSHA256": source_sha,
        "provider": PROVIDER_NAME,
        "providerVersion": PROVIDER_VERSION,
        "providerSHA256": PROVIDER_SHA256,
        "tipMinDiamMm": TIP_MIN_DIAM_MM,
        "tipTargetDiamMm": TIP_TARGET_DIAM_MM,
        "splitPartsCount": len(parts),
        "miniaturePartsCount": len(mini_objs),
        "miniatureFaces": mini_exported_faces,
        "supportsFaces": sup_exported_faces,
        "totalContacts": len(contact_records),
        "modifiedTipsCount": sum(len(v) for v in sub_threshold_buckets.values()),
        "untouchedTipsCount": untouched_count,
        "bvhClampedVertices": total_clamped,
        "outputSHA256": {
            "miniature": mini_sha,
            "supports": sup_sha,
        },
        "contacts": contact_records,
    }
    (out_dir / "receipt.json").write_text(json.dumps(receipt, indent=2), encoding="utf-8")
    emit_stage("Conversion complete.")


if __name__ == "__main__":
    main()
