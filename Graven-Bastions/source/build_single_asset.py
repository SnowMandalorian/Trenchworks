"""
Graven Bastions - Isolated Single-Asset Builder, Verifier, and 4-View Clay Renderer
Run via: python build_single_asset.py <asset_id> <Trenchworks checkout>
"""
import os
import sys
import json
import time
import gc
import subprocess
from pathlib import Path
try:
    import resource
except ImportError:
    resource = None
from release_checks import release_geometry, triangles, sha256
import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from graven_bastions_engine import extract_and_write_stl
from verify_and_render import read_binary_stl, verify_stl_file, render_neutral_clay
from tiles_wave01 import (
    build_cathedral_bastion,
    build_iron_gate,
    build_reliquary,
    build_sepulchral_passage,
    build_watchers_redoubt,
    build_ossuary_junction,
)

ASSET_SPECS = {
    "neon-gb-01": {
        "name": "Cathedral Bastion",
        "slug": "neon-gb-01-cathedral-bastion-04mm",
        "shape": "Straight",
        "nozzle": "0.4mm",
        "voxel_mm": 0.50,
        "builder": lambda v: build_cathedral_bastion(v),
        "views": {
            "hero": (-48.0, 32.0, None, 1.0),
            "opposite": (132.0, 32.0, None, 1.0),
            "topdown": (-90.0, 88.5, None, 1.0),
            "closeup": (-62.0, 22.0, (-8.0, 34.0, 44.0), 2.15),
        },
        "theme": "Gothic Siege / Fortified Cathedral Nave",
        "notes": "Asymmetric fortified nave parapet (Z=74mm), 3 recessed lancet niches with tracery mullions, corbeled cornice, peaked merlons, 4 stepped buttresses, shell-blasted East breach, rotated stone rubble, sandbags, craters, and duckboards.",
    },
    "neon-gb-02": {
        "name": "The Iron Gate",
        "slug": "neon-gb-02-the-iron-gate-04mm",
        "shape": "Straight",
        "nozzle": "0.4mm",
        "voxel_mm": 0.50,
        "builder": lambda v: build_iron_gate(v),
        "views": {
            "hero": (-55.0, 28.0, None, 1.0),
            "opposite": (125.0, 30.0, None, 1.0),
            "topdown": (-90.0, 88.5, None, 1.0),
            "closeup": (-72.0, 18.0, (0.0, 36.0, 26.0), 2.35),
        },
        "theme": "Gothic Siege / Armored Dugout Portal",
        "notes": "Deeply recessed pointed-arch blast portal with twin riveted bulkhead doors, diagonal cross-bracing, octagonal lock medallion, armored threshold, concrete cheek buttresses, barbican watch-slits, 21.5mm partial firing step (33mm continuous swept clearance target), and sandbags.",
    },
    "neon-gb-03": {
        "name": "The Reliquary",
        "slug": "neon-gb-03-the-reliquary-04mm",
        "shape": "Straight",
        "nozzle": "0.4mm",
        "voxel_mm": 0.50,
        "builder": lambda v: build_reliquary(v, fine_detail=False),
        "views": {
            "hero": (-52.0, 28.0, None, 1.0),
            "opposite": (128.0, 30.0, None, 1.0),
            "topdown": (-90.0, 88.5, None, 1.0),
            "closeup": (-78.0, 18.0, (0.0, 35.0, 32.0), 2.30),
        },
        "theme": "Gothic Siege / Fortified Memorial Shrine",
        "notes": "Tripartite pointed-arch memorial shrine with stepped altar, pitched reliquary casket, flanking votive braziers, pointed oculus gable, intact West spire & shell-sheared East pinnacle, cracked flagstones, fallen pinnacle shaft, and sandbags.",
    },
    "neon-gb-03-hd": {
        "name": "The Reliquary (0.2mm HD)",
        "slug": "neon-gb-03-hd-the-reliquary-02mm",
        "shape": "Straight",
        "nozzle": "0.2mm",
        "voxel_mm": 0.35,
        "builder": lambda v: build_reliquary(v, fine_detail=True),
        "views": {
            "hero": (-52.0, 28.0, None, 1.0),
            "opposite": (128.0, 30.0, None, 1.0),
            "topdown": (-90.0, 88.5, None, 1.0),
            "closeup": (-78.0, 18.0, (0.0, 35.0, 32.0), 2.40),
        },
        "theme": "Gothic Siege / Fortified Memorial Shrine (0.2mm HD Edition)",
        "notes": "Ultra-detail 0.2mm nozzle edition extracted at 0.35mm voxel resolution with tighter 0.46mm ashlar mortar joints, flanking lancet tracery mullions, recessed altar arcade panels, and micro-stone grain.",
    },
    "neon-gb-04": {
        "name": "Sepulchral Passage",
        "slug": "neon-gb-04-sepulchral-passage-04mm",
        "shape": "90° Corner",
        "nozzle": "0.4mm",
        "voxel_mm": 0.50,
        "builder": lambda v: build_sepulchral_passage(v),
        "views": {
            "hero": (132.0, 34.0, None, 1.0),
            "opposite": (-48.0, 32.0, None, 1.0),
            "topdown": (-90.0, 88.5, None, 1.0),
            "closeup": (135.0, 24.0, (32.0, -32.0, 50.0), 2.20),
        },
        "theme": "Gothic Siege / Ruined Cloister Corner",
        "notes": "90-degree trench corner framed by 3 fractured clustered Gothic piers with stepped plinths, course-quantized jagged masonry break-edges, pierced ruined lancet windows, fallen column drums, rotated stone rubble, and turning duckboards.",
    },
    "neon-gb-05": {
        "name": "The Watcher's Redoubt",
        "slug": "neon-gb-05-watchers-redoubt-04mm",
        "shape": "90° Corner",
        "nozzle": "0.4mm",
        "voxel_mm": 0.50,
        "builder": lambda v: build_watchers_redoubt(v),
        "views": {
            "hero": (135.0, 34.0, None, 1.0),
            "opposite": (-45.0, 32.0, None, 1.0),
            "topdown": (-90.0, 88.5, None, 1.0),
            "closeup": (140.0, 26.0, (35.0, -35.0, 56.0), 2.30),
        },
        "theme": "Gothic Siege / Fortified Observation Redoubt",
        "notes": "Command octagonal Gothic observation turret on SE corner (Z=71mm) with corbeled parapet crown, recessed nominal 33mm fighting deck, pointed observation loopholes, 4 sloped buttress ribs, external stone access steps, ribbed trench walls, and sandbags.",
    },
    "neon-gb-06": {
        "name": "The Ossuary Junction",
        "slug": "neon-gb-06-ossuary-junction-04mm",
        "shape": "T-Junction",
        "nozzle": "0.4mm",
        "voxel_mm": 0.50,
        "builder": lambda v: build_ossuary_junction(v),
        "views": {
            "hero": (52.0, 32.0, None, 1.0),
            "opposite": (-128.0, 32.0, None, 1.0),
            "topdown": (-90.0, 88.5, None, 1.0),
            "closeup": (76.0, 22.0, (0.0, -32.0, 34.0), 2.25),
        },
        "theme": "Gothic Siege / Memorial T-Junction",
        "notes": "Three-way fortified trench intersection anchored by 3 recessed Gothic ossuary memorial bays with reliquary urns along the South spine wall, corbeled cornice, battle-breached gable parapet, intact NW & shattered NE octagonal gate-piers, and T-crossing duckboards.",
    },
}


def run_asset(asset_id, root_dir, repo):
    for _d in ("stl", "previews", "validation", "examples", "integration"):
        os.makedirs(os.path.join(root_dir, _d), exist_ok=True)
    spec = ASSET_SPECS[asset_id]
    t0 = time.time()
    sdf, x, y, z = spec["builder"](spec["voxel_mm"])
    t_sdf = time.time() - t0

    stl_rel = f"stl/{spec['slug']}.stl"
    stl_abs = os.path.join(root_dir, stl_rel)
    t1 = time.time()
    extract_and_write_stl(sdf, x, y, z, stl_abs, shape=spec["shape"])
    del sdf
    gc.collect()
    t_mc = time.time() - t1

    t2 = time.time()
    report = verify_stl_file(stl_abs, shape=spec["shape"])
    report.update(release_geometry(triangles(stl_abs),spec["shape"],repo,asset_id))
    report["sha256"] = sha256(stl_abs)
    report["build_metadata"] = json.load(open(stl_abs+".build.json"))
    check=subprocess.run(['node','--experimental-strip-types',str(Path(__file__).with_name('verify_official.mjs')),str(repo),stl_abs],capture_output=True,text=True)
    report['official_validator']={'returncode':check.returncode,'stdout':check.stdout,'stderr':check.stderr}
    report["release_pass"] = bool(check.returncode==0 and report["trenchworks_binaryStl_compatible"] and report["release_geometry_pass"])
    report["asset_id"] = asset_id
    report["name"] = spec["name"]
    report["tile_shape"] = spec["shape"]
    report["nozzle_profile"] = spec["nozzle"]
    report["voxel_spacing_mm"] = spec["voxel_mm"]
    t_val = time.time() - t2

    val_rel = f"validation/{asset_id}.json"
    with open(os.path.join(root_dir, val_rel), "w") as f:
        json.dump(report, f, indent=2)

    if not report["release_pass"]:
        raise RuntimeError(f"{asset_id} failed hard release gates; see {val_rel}")

    # Render all 4 neutral-clay views using one shared STL load
    t3 = time.time()
    _, v0, v1, v2 = read_binary_stl(stl_abs)
    cached_verts = np.stack([v0, v1, v2], axis=1)
    del v0, v1, v2

    view_paths = {}
    view_imgs = []
    view_labels = {
        "hero": "ISOMETRIC HERO VIEW",
        "opposite": "OPPOSITE ISOMETRIC VIEW",
        "topdown": "TOP-DOWN GAMEPLAY VIEW",
        "closeup": "ARCHITECTURAL DETAIL CLOSE-UP",
    }
    sub_base = (
        f"{report['triangles']:,} tris | "
        f"{report['dimensions_mm'][0]:.1f}x{report['dimensions_mm'][1]:.1f}x{report['dimensions_mm'][2]:.1f} mm | "
        f"{report['volume_cm3']:.1f} cm3 | OH>45: {report['overhang_triangles_gt_45deg']}"
    )
    for vkey in ("hero", "opposite", "topdown", "closeup"):
        az, el, foc, zm = spec["views"][vkey]
        png_rel = f"previews/{asset_id}-{vkey}.png"
        png_abs = os.path.join(root_dir, png_rel)
        render_neutral_clay(
            stl_abs, png_abs, azim_deg=az, elev_deg=el,
            width=760, height=570,
            title=f"{asset_id.upper()} | {spec['name']} - {view_labels[vkey]}",
            subtitle=sub_base,
            focus_xyz=foc, zoom=zm, cached_verts=cached_verts,
        )
        view_paths[vkey] = png_rel
        view_imgs.append(Image.open(png_abs).resize((600, 450), Image.LANCZOS))

    # Build 2x2 per-asset sheet
    sheet = Image.new("RGB", (1200, 900), (24, 26, 30))
    for i, im in enumerate(view_imgs):
        r, c = divmod(i, 2)
        sheet.paste(im, (c * 600, r * 450))
    sheet_rel = f"previews/{asset_id}-sheet.png"
    sheet.save(os.path.join(root_dir, sheet_rel))
    t_ren = time.time() - t3

    rss_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0 if resource else 0.0
    print(
        f"[{asset_id}] {spec['name']} ({spec['nozzle']}, {spec['voxel_mm']}mm): "
        f"SDF={t_sdf:.1f}s MC={t_mc:.1f}s VAL={t_val:.1f}s REN={t_ren:.1f}s | "
        f"tris={report['triangles']:,} | pass={report['trenchworks_binaryStl_compatible']} | "
        f"OH={report['overhang_triangles_gt_45deg']} (max={report['max_overhang_angle_deg']}deg) | "
        f"floor={report['min_trench_floor_mm']}mm | clear={report['min_corridor_clear_width_mm']}mm | "
        f"sock={report['magnet_sockets_verified']}/8 | RSS={rss_mb:.0f}MB"
    )


if __name__ == "__main__":
    aid = sys.argv[1]
    root = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
    run_asset(aid, root, sys.argv[2])
