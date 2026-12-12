"""Standard-library audit of a full three-study run. Does not certify printing."""
import argparse
import hashlib
import json
import math
import struct
from pathlib import Path

MANIFEST = json.loads(Path(__file__).with_name("sources.json").read_text())
EXPECTED = {"cathedral": 50, "necropolis": 29, "timber": 72}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def validate_pose(instance):
    key, recipe = instance["asset"], instance["recipe"]
    require(recipe["sourceSha256"] == MANIFEST[key]["sha256"], "pose hash: " + key)
    require(recipe["version"] == 1 and len(recipe["operations"]) == 1, "expected one operation")
    operation = recipe["operations"][0]
    m = operation["matrix"]
    require(operation["op"] == "transform" and len(m) == 16, "bad operation")
    require(all(math.isfinite(v) for v in m) and m[12:] == [0, 0, 0, 1], "bad affine")
    a, b, c, _, d, e, f, _, g, h, i = m[:11]
    det = a*(e*i-f*h) - b*(d*i-f*g) + c*(d*h-e*g)
    require(math.isfinite(det) and det > 0, "nonpositive determinant")


def digest(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def verify_sources(root):
    paths = [p for p in root.rglob("*") if p.suffix.lower() in (".bin", ".stl")]
    for key, row in MANIFEST.items():
        names = [row["filename"], row["sha256"][:12] + "-" + row["filename"]]
        matches = (p for p in paths if p.name in names and p.stat().st_size == row["bytes"])
        match = next((p for p in matches if digest(p) == row["sha256"]), None)
        require(match is not None, "missing or modified source: " + key)
        if "header_filename" in row:
            require(digest(match.with_name(row["header_filename"])) == row["header_sha256"], "glTF header")
        else:
            with match.open("rb") as file:
                faces = struct.unpack_from("<I", file.read(84), 80)[0]
                require(faces == row["source_faces"] and 84+50*faces == row["bytes"], "STL count")


def audit(folder):
    seen, image_hashes, results = set(), set(), {}
    for slug, count in EXPECTED.items():
        doc = json.loads((folder / f"{slug}-scene.json").read_text())
        poses, sources = doc["instances"], doc["sources"]
        require(doc["scene"] == slug and len(poses) == count, "incomplete: " + slug)
        require(set(sources) == {pose["asset"] for pose in poses}, "inconsistent source table")
        for pose in poses:
            validate_pose(pose)
        for key, row in sources.items():
            require(all(row[k] == v for k, v in MANIFEST[key].items()), "manifest: " + key)
            require(row["imported_faces"] > 0 and
                    row["imported_faces"] - row["source_faces"] == row["face_count_delta"], "face counts")
        seen.update(sources)
        require([v["name"] for v in doc["views"]] == ["hero", "reverse", "detail"], "view order")
        for view in doc["views"]:
            file = folder / f"{slug}-{view['name']}.png"
            require(file.name == view["image"] and digest(file) == view["sha256"], "hash: " + file.name)
            with file.open("rb") as image:
                header = image.read(24)
            require(header[:8] == b"\x89PNG\r\n\x1a\n", "not PNG")
            width, height = struct.unpack_from(">II", header, 16)
            require([width, height] == doc["resolution"], "dimension mismatch")
            require(math.isclose(width/view["orthographic_width_mm"], view["pixels_per_mm"]), "scale")
            image_hashes.add(view["sha256"])
        results[slug] = {
            "placements": count,
            "source_count": len(sources),
            "faces_across_instances": sum(sources[p["asset"]]["imported_faces"] for p in poses),
            "import_delta_per_source": {k: r["face_count_delta"] for k, r in sources.items()
                                        if r["face_count_delta"]},
        }
    require(seen == set(MANIFEST) and len(image_hashes) == 9, "incomplete gallery")
    return {"distinct_source_meshes": len({x["sha256"] for x in MANIFEST.values()}),
            "images": len(image_hashes), "visual_only": True, "scenes": results}


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("folder", type=Path)
    args.add_argument("--sources", type=Path)
    config = args.parse_args()
    if config.sources:
        verify_sources(config.sources)
    result = audit(config.folder)
    result["raw_sources_checked"] = config.sources is not None
    print(json.dumps(result, indent=2))
