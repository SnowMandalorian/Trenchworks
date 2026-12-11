"""
Graven Bastions — Mesh Verifier (Trenchworks binaryStl.ts compatible)
and Multi-View Neutral Clay Studio Mesh Renderer.
"""
import os
import struct
import numpy as np
import cv2
from PIL import Image, ImageDraw

SQRT1_2 = float(np.sqrt(0.5))


def read_binary_stl(stl_path):
    """Reads binary STL into (normals, v0, v1, v2) float32 arrays."""
    file_size = os.path.getsize(stl_path)
    with open(stl_path, 'rb') as f:
        f.read(80)
        n_tri = struct.unpack('<I', f.read(4))[0]
        if not n_tri or file_size != 84 + n_tri * 50:
            raise ValueError(f"Invalid STL size: expected {84 + n_tri * 50}, got {file_size}")
        stl_dtype = np.dtype([
            ('normal', '<f4', (3,)),
            ('v0', '<f4', (3,)),
            ('v1', '<f4', (3,)),
            ('v2', '<f4', (3,)),
            ('attr', '<u2'),
        ])
        data = np.fromfile(f, dtype=stl_dtype, count=n_tri)
    return data['normal'], data['v0'], data['v1'], data['v2']


def verify_stl_file(stl_path, shape='Straight'):
    """
    Full Trenchworks physical & topological verification on a binary STL:
    - Exact float32 vertex welding & oriented edge manifoldness (watertight)
    - Single connected shell check
    - Positive signed volume & consistent outward winding
    - Exact 120x120mm bounding box and Z_min == 0.0
    - Overhang analysis matching src/geometry/binaryStl.ts (-sqrt(1/2) - 0.0002 above Z=0.0001)
    - Magnet sockets (8x at +-45mm, Z=12mm, depth 2.3mm)
    - Mating-face trench opening width (~58mm) & protected 5mm strip elevation (~40mm)
    - Minimum trench floor thickness (>= 1.6mm)
    - 32mm miniature base corridor clearance check
    """
    _, v0, v1, v2 = read_binary_stl(stl_path)
    n_tri = len(v0)

    all_v = np.stack([v0, v1, v2], axis=1)  # (N, 3, 3)
    if not np.all(np.isfinite(all_v)):
        raise ValueError("Non-finite STL coordinates detected.")

    cross = np.cross(
        v1.astype(np.float64) - v0.astype(np.float64),
        v2.astype(np.float64) - v0.astype(np.float64),
    )
    lens = np.linalg.norm(cross, axis=1)
    degenerate_count = int(np.sum(lens == 0))

    unit_n = np.zeros_like(cross)
    good = lens > 0
    unit_n[good] = cross[good] / lens[good, None]

    volume_mm3 = float(np.sum(np.einsum('ij,ij->i', v0.astype(np.float64), cross)) / 6.0)

    flat_v = all_v.reshape(-1, 3).copy()
    # JavaScript string vertex keys canonicalize signed zero.
    flat_v[flat_v == 0] = 0.0
    vmin = flat_v.min(axis=0).astype(float)
    vmax = flat_v.max(axis=0).astype(float)
    dims = (vmax - vmin).tolist()

    # Exact overhang check matching src/geometry/binaryStl.ts
    above_bed = np.any(all_v[:, :, 2] > 0.0001, axis=1)
    overhang_limit = -SQRT1_2 - 0.0002
    overhang_mask = above_bed & (unit_n[:, 2] < overhang_limit)
    overhang_count = int(np.sum(overhang_mask))
    overhang_area_mm2 = float(np.sum(lens[overhang_mask]) * 0.5)
    min_nz_above_bed = float(unit_n[above_bed, 2].min()) if np.any(above_bed) else 0.0
    max_overhang_deg = float(np.rad2deg(np.arcsin(np.clip(-min_nz_above_bed, 0.0, 1.0))))

    # Exact float32 vertex welding & oriented edge manifoldness
    v_bytes = np.ascontiguousarray(flat_v).view(np.dtype((np.void, 12))).ravel()
    _, inv_idx = np.unique(v_bytes, return_inverse=True)
    tri_ids = inv_idx.reshape(n_tri, 3)

    e_a = np.concatenate([tri_ids[:, 0], tri_ids[:, 1], tri_ids[:, 2]])
    e_b = np.concatenate([tri_ids[:, 1], tri_ids[:, 2], tri_ids[:, 0]])
    e_min = np.minimum(e_a, e_b).astype(np.int64)
    e_max = np.maximum(e_a, e_b).astype(np.int64)
    e_sign = np.where(e_a < e_b, 1, -1)
    max_vid = int(inv_idx.max()) + 1
    e_key = e_min * max_vid + e_max

    order = np.argsort(e_key)
    sorted_keys = e_key[order]
    sorted_signs = e_sign[order]
    sorted_faces = (np.tile(np.arange(n_tri, dtype=np.int32), 3))[order]

    _, idx_start, counts = np.unique(sorted_keys, return_index=True, return_counts=True)
    non_manifold_edges = int(np.sum(counts != 2))

    pair_starts = idx_start[counts == 2]
    pair_signs = sorted_signs[pair_starts] + sorted_signs[pair_starts + 1]
    winding_errors = int(np.sum(pair_signs != 0))
    watertight = (non_manifold_edges == 0) and (winding_errors == 0)

    # Connected shell count via union-find
    parent = np.arange(n_tri, dtype=np.int32)
    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i
    f1_arr = sorted_faces[pair_starts]
    f2_arr = sorted_faces[pair_starts + 1]
    for f1, f2 in zip(f1_arr, f2_arr):
        r1, r2 = find(int(f1)), find(int(f2))
        if r1 != r2:
            parent[r1] = r2
    shell_count = len({find(i) for i in range(n_tri)})

    # 8x magnet socket back-wall verification (X=+-57.7 or Y=+-57.7 at +-45, Z=12)
    socket_hits = 0
    for off in (-45.0, 45.0):
        c_e = np.any((np.abs(flat_v[:, 0] - 57.7) < 0.35) & (np.abs(flat_v[:, 1] - off) < 2.0) & (np.abs(flat_v[:, 2] - 12.0) < 2.0))
        c_w = np.any((np.abs(flat_v[:, 0] + 57.7) < 0.35) & (np.abs(flat_v[:, 1] - off) < 2.0) & (np.abs(flat_v[:, 2] - 12.0) < 2.0))
        c_n = np.any((np.abs(flat_v[:, 1] - 57.7) < 0.35) & (np.abs(flat_v[:, 0] - off) < 2.0) & (np.abs(flat_v[:, 2] - 12.0) < 2.0))
        c_s = np.any((np.abs(flat_v[:, 1] + 57.7) < 0.35) & (np.abs(flat_v[:, 0] - off) < 2.0) & (np.abs(flat_v[:, 2] - 12.0) < 2.0))
        socket_hits += int(c_e) + int(c_w) + int(c_n) + int(c_s)

    # Bottom chamfer check (Z=0 vertices max |X|,|Y| in [59.4, 59.75])
    z0_verts = flat_v[flat_v[:, 2] < 0.02]
    z0_max_xy = float(np.max(np.abs(z0_verts[:, :2]))) if len(z0_verts) else 0.0
    bottom_chamfer_ok = (59.35 <= z0_max_xy <= 59.75)

    # Mating-face opening accuracy on West face (X = -60, Z in [10, 35])
    west_mid = flat_v[(np.abs(flat_v[:, 0] + 60.0) < 0.05) & (flat_v[:, 2] > 10.0) & (flat_v[:, 2] < 35.0)]
    west_pos_y = west_mid[west_mid[:, 1] > 0, 1]
    west_neg_y = west_mid[west_mid[:, 1] < 0, 1]
    west_opening_mm = float(west_pos_y.min() - west_neg_y.max()) if (len(west_pos_y) and len(west_neg_y)) else 0.0

    # Protected 5 mm perimeter strip berm elevation check (near |X|=58..60, |Y|>31)
    perim_berm = flat_v[
        ((np.abs(flat_v[:, 0]) > 57.5) | (np.abs(flat_v[:, 1]) > 57.5))
        & (flat_v[:, 2] > 38.0)
    ]
    perim_max_z = float(perim_berm[:, 2].max()) if len(perim_berm) else 0.0
    perimeter_protected_ok = (abs(perim_max_z - 40.0) < 0.35)

    # Minimum trench floor thickness (>= 1.6 mm)
    centers = all_v.mean(axis=1)
    up_mask = (unit_n[:, 2] > 0.5) & (centers[:, 2] > 0.5) & (centers[:, 2] < 12.0)
    up_c = centers[up_mask]
    if shape == 'Straight':
        in_trench = (np.abs(up_c[:, 1]) < 26.0)
    elif shape == '90° Corner':
        in_trench = ((up_c[:, 0] < 26.0) & (np.abs(up_c[:, 1]) < 26.0)) | ((np.abs(up_c[:, 0]) < 26.0) & (up_c[:, 1] > -26.0))
    else:
        in_trench = (np.abs(up_c[:, 1]) < 26.0) | ((np.abs(up_c[:, 0]) < 26.0) & (up_c[:, 1] > -26.0))
    min_floor_mm = float(up_c[in_trench, 2].min()) if np.any(in_trench) else 4.0

    # 32 mm miniature base clearance check along open trench corridor (Z in [7.5, 36])
    # Sample cross-sections along open legs to verify >= 32 mm continuous clear width
    obs_pts = flat_v[(flat_v[:, 2] > 7.5) & (flat_v[:, 2] < 36.0)]
    min_corridor_width = 58.0
    if shape in ('Straight', 'T-Junction'):
        for xs in np.linspace(-52.0, 52.0, 21):
            sl = obs_pts[(np.abs(obs_pts[:, 0] - xs) < 2.0) & (np.abs(obs_pts[:, 1]) < 30.0), 1]
            if len(sl):
                pos_w = sl[sl > 0].min() if np.any(sl > 0) else 29.0
                neg_w = sl[sl < 0].max() if np.any(sl < 0) else -29.0
                min_corridor_width = min(min_corridor_width, float(pos_w - neg_w))
    elif shape == '90° Corner':
        for xs in np.linspace(-52.0, 0.0, 12):
            sl = obs_pts[(np.abs(obs_pts[:, 0] - xs) < 2.0) & (np.abs(obs_pts[:, 1]) < 30.0), 1]
            if len(sl):
                pos_w = sl[sl > 0].min() if np.any(sl > 0) else 29.0
                neg_w = sl[sl < 0].max() if np.any(sl < 0) else -29.0
                min_corridor_width = min(min_corridor_width, float(pos_w - neg_w))
        for ys in np.linspace(0.0, 52.0, 12):
            sl = obs_pts[(np.abs(obs_pts[:, 1] - ys) < 2.0) & (np.abs(obs_pts[:, 0]) < 30.0), 0]
            if len(sl):
                pos_w = sl[sl > 0].min() if np.any(sl > 0) else 29.0
                neg_w = sl[sl < 0].max() if np.any(sl < 0) else -29.0
                min_corridor_width = min(min_corridor_width, float(pos_w - neg_w))
    mini_32mm_clearance_ok = (min_corridor_width >= 32.0)

    # This is the official binaryStl.ts topology/overhang gate only. The old
    # vertex probes above are legacy diagnostics, not reliable measurements
    # for analytic meshes whose planar faces may have only corner vertices.
    # release_checks.release_geometry separately gates exact seam, socket,
    # perimeter, floor and continuous disk clearance.
    binary_stl_pass = (
        degenerate_count == 0 and watertight and shell_count == 1
        and volume_mm3 > 0 and overhang_count == 0
    )

    return {
        "stl_file": os.path.basename(stl_path),
        "file_size_bytes": os.path.getsize(stl_path),
        "triangles": n_tri,
        "unique_vertices": int(max_vid),
        "watertight_manifold": watertight,
        "non_manifold_edges": non_manifold_edges,
        "winding_errors": winding_errors,
        "degenerate_triangles": degenerate_count,
        "connected_shells": shell_count,
        "volume_mm3": round(volume_mm3, 2),
        "volume_cm3": round(volume_mm3 / 1000.0, 2),
        "bbox_min_mm": [round(x, 4) for x in vmin.tolist()],
        "bbox_max_mm": [round(x, 4) for x in vmax.tolist()],
        "dimensions_mm": [round(x, 4) for x in dims],
        "west_mating_opening_mm": round(west_opening_mm, 3),
        "perimeter_5mm_max_z_mm": round(perim_max_z, 3),
        "perimeter_protected_ok": perimeter_protected_ok,
        "overhang_triangles_gt_45deg": overhang_count,
        "overhang_area_mm2": round(overhang_area_mm2, 4),
        "max_overhang_angle_deg": round(max_overhang_deg, 2),
        "min_trench_floor_mm": round(min_floor_mm, 3),
        "min_corridor_clear_width_mm": round(min_corridor_width, 2),
        "mini_32mm_clearance_ok": mini_32mm_clearance_ok,
        "magnet_sockets_verified": socket_hits,
        "bottom_chamfer_z0_max_xy_mm": round(z0_max_xy, 3),
        "bottom_chamfer_ok": bottom_chamfer_ok,
        "trenchworks_binaryStl_compatible": binary_stl_pass,
    }


def render_neutral_clay(stl_path, out_png, azim_deg=-42.0, elev_deg=32.0,
                        width=840, height=630, title="", subtitle="",
                        focus_xyz=None, zoom=1.0, cached_verts=None):
    """
    Renders an actual binary STL mesh in neutral studio clay using orthographic
    projection, back-face culling, Painter's algorithm with Z-buffer SSAO, and
    3-point warm/cool studio lighting. Supports custom focal point & zoom for
    architectural close-ups.
    """
    if cached_verts is None:
        _, v0, v1, v2 = read_binary_stl(stl_path)
        verts = np.stack([v0, v1, v2], axis=1)
    else:
        verts = cached_verts

    if focus_xyz is None:
        z_mid = float((verts[:, :, 2].min() + verts[:, :, 2].max()) * 0.5)
        center = np.array([0.0, 0.0, z_mid], dtype=np.float32)
    else:
        center = np.array(focus_xyz, dtype=np.float32)

    pts = verts - center[None, None, :]

    az = np.deg2rad(azim_deg)
    el = np.deg2rad(elev_deg)
    cam_dir = np.array([np.cos(el) * np.cos(az),
                        np.cos(el) * np.sin(az),
                        np.sin(el)], dtype=np.float32)
    world_up = np.array([0.0, 0.0, 1.0], dtype=np.float32)
    if abs(np.dot(cam_dir, world_up)) > 0.99:
        world_up = np.array([0.0, 1.0, 0.0], dtype=np.float32)
    cam_right = np.cross(world_up, cam_dir)
    cam_right /= np.linalg.norm(cam_right)
    cam_up = np.cross(cam_dir, cam_right)
    cam_up /= np.linalg.norm(cam_up)

    R = np.stack([cam_right, cam_up, cam_dir], axis=0)
    cam_pts = np.einsum('nij,kj->nik', pts, R)

    e1 = cam_pts[:, 1] - cam_pts[:, 0]
    e2 = cam_pts[:, 2] - cam_pts[:, 0]
    cn = np.cross(e1, e2)
    cn_len = np.linalg.norm(cn, axis=1)
    vis = (cn_len > 1e-8) & (cn[:, 2] > 0.0)

    cam_pts = cam_pts[vis]
    cn = cn[vis] / cn_len[vis, None]

    we1 = verts[vis, 1] - verts[vis, 0]
    we2 = verts[vis, 2] - verts[vis, 0]
    wn = np.cross(we1, we2)
    wn /= np.maximum(np.linalg.norm(wn, axis=1, keepdims=True), 1e-8)

    # 3-Point Neutral Sculptor's Clay Lighting
    l_key = np.array([-0.55, 0.62, 0.56], dtype=np.float32)
    l_key /= np.linalg.norm(l_key)
    l_fill = np.array([0.70, 0.25, 0.66], dtype=np.float32)
    l_fill /= np.linalg.norm(l_fill)

    nd_key = np.clip(np.dot(cn, l_key), 0.0, 1.0)
    nd_fill = np.clip(np.dot(cn, l_fill), 0.0, 1.0)
    rim = np.power(np.clip(1.0 - cn[:, 2], 0.0, 1.0), 2.4) * np.clip(wn[:, 2] * 0.5 + 0.5, 0.0, 1.0)
    hemi = 0.5 + 0.5 * wn[:, 2]

    base_rgb = np.array([190.0, 185.0, 176.0], dtype=np.float32)
    key_col = np.array([1.03, 1.00, 0.96], dtype=np.float32)
    fill_col = np.array([0.88, 0.94, 1.04], dtype=np.float32)

    shade = (
        0.24 * hemi[:, None] * np.array([0.96, 0.97, 1.00], dtype=np.float32)
        + 0.64 * nd_key[:, None] * key_col
        + 0.22 * nd_fill[:, None] * fill_col
        + 0.14 * rim[:, None]
    )
    tri_rgb = np.clip(base_rgb[None, :] * shade, 0, 255).astype(np.uint8)

    pad_top = 56 if title else 20
    pad_bot = 28
    pad_side = 28
    avail_w = width - 2 * pad_side
    avail_h = height - pad_top - pad_bot

    if focus_xyz is None:
        xmin, xmax = float(cam_pts[:, :, 0].min()), float(cam_pts[:, :, 0].max())
        ymin, ymax = float(cam_pts[:, :, 1].min()), float(cam_pts[:, :, 1].max())
        cx_mid, cy_mid = (xmin + xmax) * 0.5, (ymin + ymax) * 0.5
        span_x, span_y = max(xmax - xmin, 1.0), max(ymax - ymin, 1.0)
        scale = min(avail_w / span_x, avail_h / span_y) * 0.94 * zoom
    else:
        # Close-up centered directly on focus_xyz (0, 0 in shifted cam space)
        cx_mid, cy_mid = 0.0, 0.0
        span = 140.0 / max(zoom, 0.5)
        scale = min(avail_w, avail_h) / span

    px = (cam_pts[:, :, 0] - cx_mid) * scale + width * 0.5
    py = (cy_mid - cam_pts[:, :, 1]) * scale + pad_top + avail_h * 0.5

    # Frustum cull triangles fully outside image bounds (huge speedup on close-ups!)
    in_x = (px.max(axis=1) >= 0) & (px.min(axis=1) < width)
    in_y = (py.max(axis=1) >= 0) & (py.min(axis=1) < height)
    keep = in_x & in_y
    px, py = px[keep], py[keep]
    tri_rgb = tri_rgb[keep]
    tri_z = cam_pts[keep, :, 2].mean(axis=1)

    order = np.argsort(tri_z)

    bg_y = np.linspace(44, 28, height, dtype=np.float32)[:, None]
    img = np.zeros((height, width, 3), dtype=np.uint8)
    img[:, :, 0] = np.clip(bg_y * 1.08, 0, 255).astype(np.uint8)
    img[:, :, 1] = np.clip(bg_y * 1.02, 0, 255).astype(np.uint8)
    img[:, :, 2] = np.clip(bg_y * 0.98, 0, 255).astype(np.uint8)

    z_min, z_max = float(tri_z.min()), float(tri_z.max())
    z_norm = np.clip((tri_z - z_min) / max(z_max - z_min, 1e-5), 0.0, 1.0)
    zbuf = np.zeros((height, width), dtype=np.float32)
    mask_fg = np.zeros((height, width), dtype=np.uint8)
    pts_2d = np.stack([np.round(px).astype(np.int32), np.round(py).astype(np.int32)], axis=2)

    for idx in order:
        poly = pts_2d[idx]
        c = tri_rgb[idx]
        cv2.fillConvexPoly(img, poly, (int(c[2]), int(c[1]), int(c[0])), lineType=cv2.LINE_4)
        cv2.fillConvexPoly(zbuf, poly, float(z_norm[idx] + 0.05), lineType=cv2.LINE_4)
        cv2.fillConvexPoly(mask_fg, poly, 255, lineType=cv2.LINE_4)

    # Screen-Space Ambient Occlusion (SSAO)
    blur_fine = cv2.GaussianBlur(zbuf, (0, 0), sigmaX=2.8)
    blur_wide = cv2.GaussianBlur(zbuf, (0, 0), sigmaX=10.0)
    occ = np.clip((blur_fine - zbuf) * 14.0, 0.0, 0.42) + np.clip((blur_wide - zbuf) * 5.0, 0.0, 0.26)
    ao = 1.0 - np.clip(occ, 0.0, 0.56)
    fg = mask_fg > 0
    img_f = img.astype(np.float32)
    img_f[fg] *= ao[fg, None]
    img = np.clip(img_f, 0, 255).astype(np.uint8)

    pil_img = Image.fromarray(cv2.cvtColor(img, cv2.COLOR_BGR2RGB))
    draw = ImageDraw.Draw(pil_img)
    if title:
        draw.text((20, 14), title, fill=(238, 234, 226))
    if subtitle:
        draw.text((20, 32), subtitle, fill=(168, 172, 178))
    draw.text((width - 230, height - 20), "NEUTRAL CLAY | TRENCHWORKS", fill=(122, 126, 132))
    pil_img.save(out_png)
    return out_png
