"""Reproduce the original Siege Lines pack for the v0.2 app.
Run from any directory; the checked-in handoff manifest is never modified.
Requires examples/siege-lines/source/requirements.txt.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse, hashlib, json, shutil, subprocess, sys

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "examples/siege-lines/source"
DEST = ROOT / "src/assets/siege-lines"

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--standard-only", action="store_true")
    parser.add_argument("--no-thumbnails", action="store_true")
    args = parser.parse_args()
    with TemporaryDirectory(prefix="trenchworks-siege-") as tmp:
        work = Path(tmp) / "siege"
        shutil.copytree(SOURCE, work / "source")
        cmd = [sys.executable, str(work / "source/generate.py")]
        if args.standard_only:
            cmd.append("--standard-only")
        subprocess.run(cmd, check=True)
        subprocess.run([sys.executable, str(work / "source/verify.py")], check=True)
        records = json.loads((work / "manifest.json").read_text())
        expected = 16 if args.standard_only else 20
        if len(records) != 16 or sum(len(r["profiles"]) for r in records) != expected:
            raise ValueError("Incomplete generated collection")
        stage = Path(tmp) / "ready"
        stage.mkdir()
        catalog = []
        if not args.no_thumbnails:
            sys.path.insert(0, str(work / "source"))
            from render import actor, render
        for record in records:
            for profile in record["profiles"]:
                src = work / profile["file"]
                sha = hashlib.sha256(src.read_bytes()).hexdigest()
                if sha != profile["sha256"]:
                    raise ValueError(f"Hash mismatch: {src}")
                shutil.copy2(src, stage / src.name)
                dims = profile["validation"]["dimensions_mm"]
                thumb = src.stem + ".png"
                if not args.no_thumbnails:
                    render([actor(src)], stage / thumb, (0, 0, dims[2]/2),
                           max(dims)*0.75, size=(320, 240))
                catalog.append({
                    "id": src.stem, "name": record["name"] +
                        (" (HD)" if profile["nozzle_mm"] == 0.2 else ""),
                    "category": record["category"], "keywords": record["tags"],
                    "zones": record["placement_candidates"],
                    "mm": max(dims), "nozzle": profile["nozzle_mm"],
                    "file": src.name, "sha256": sha,
                    "thumbnail": None if args.no_thumbnails else thumb,
                    "triangles": profile["validation"]["triangles"],
                    "steepDownwardFaces": profile["validation"]["steep_downward_faces"],
                })
        (stage / "catalog.json").write_text(json.dumps(catalog, indent=2))
        DEST.mkdir(parents=True, exist_ok=True)
        # Copy only after complete successful generation and verification.
        # Remove prior generated records/meshes only; preserve other files.
        for pattern in ("*.stl", "*.png", "catalog.json"):
            for old in DEST.glob(pattern):
                old.unlink()
        for path in stage.iterdir():
            shutil.copy2(path, DEST / path.name)
        print(f"Prepared {len(catalog)} verified mesh candidates in {DEST}")

if __name__ == "__main__":
    main()
