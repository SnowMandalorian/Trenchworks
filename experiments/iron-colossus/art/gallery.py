"""Place the actual rendered PNGs, unretouched, in a three-plate private folio."""
import argparse
import hashlib
import json
from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.pdfgen import canvas

plates = [
    ("cathedral", "The Forsaken Cathedral", "235 × 196",
     "The last light falls on Saint Hugh. A broken aisle runs between the iron and the choir.",
     "Carved stone  /  Lincoln 3D Scans", "Terrain4Print, Devon Jones, Oliver Laric / Lincoln 3D Scans, Poly Haven"),
    ("necropolis", "The Iron Necropolis", "245 × 195",
     "A copper stair curls above an abandoned works. The circular opening frames the deserted catwalk.",
     "The turbine hall  /  CQIndustry", "medicationforall / CQIndustry, Terrain4Print, Devon Jones"),
    ("timber", "The Mud-and-Timber Front", "248 × 175",
     "A buckled plank walk ends at a split wall. The grain changes direction where old boards brace the breach.",
     "Reused boards  /  Ratty Docks", "Terrain4Print, Devon Jones, Poly Haven, medicationforall / CQIndustry"),
]
paper, ink, bronze, neutral = "#F8F4ED", "#161A21", "#99512B", "#4A505A"
width, height = 1100, 730


def make(folder, target):
    if target.exists():
        raise FileExistsError(target)
    pdf = canvas.Canvas(str(target), pagesize=(width, height), pageCompression=1)
    pdf.setTitle("Iron Colossus  |  Three studies in miniature")
    pdf.setAuthor("Trenchworks")

    def label(x, y, string, size=12, font="Helvetica", color=ink, right=False):
        pdf.setFillColor(HexColor(color))
        pdf.setFont(font, size)
        (pdf.drawRightString if right else pdf.drawString)(x, y, string)

    for index, (slug, title, size, story, detail, credit) in enumerate(plates, 1):
        scene = json.loads((folder / (slug + "-scene.json")).read_text())
        views = {view["name"]: view for view in scene["views"]}

        def photo(name, x, y, w):
            file = folder / f"{slug}-{name}.png"
            if hashlib.sha256(file.read_bytes()).hexdigest() != views[name]["sha256"]:
                raise ValueError(f"Image hash mismatch: {file}")
            pdf.drawImage(str(file), x, y, width=w, height=.75*w)

        pdf.setFillColor(HexColor(paper))
        pdf.rect(0, 0, width, height, stroke=0, fill=1)
        label(35, 700, "T R E N C H W O R K S      /      I R O N   C O L O S S U S", 10, "Helvetica-Bold", bronze)
        label(1065, 700, f"MINIATURE STUDIES      /      0{index}   OF   03", 10, "Helvetica-Bold", bronze, True)
        label(33, 647, title, 44, "Times-Roman")
        label(1065, 649, f"Exhibition base   {size} mm", 13, "Helvetica", neutral, True)
        label(35, 618, story, 15, "Helvetica", neutral)
        photo("hero", 35, 89, 680)
        photo("reverse", 735, 351.5, 330)
        photo("detail", 735, 89, 330)
        bar = 680 * 32 / views["hero"]["orthographic_width_mm"]
        pdf.setStrokeColor(HexColor(bronze))
        pdf.setLineWidth(1.6)
        pdf.line(35, 69, 35+bar, 69)
        for x in (35, 35+bar):
            pdf.line(x, 65, x, 73)
        label(45+bar, 65, "32 mm in the main view’s image plane", 11, "Helvetica", bronze)
        label(735, 65, detail, 11, "Helvetica", bronze)
        label(35, 36, "Geometry: " + credit, 10, "Helvetica", neutral)
        label(1065, 36, "Private visual study   /   Not a validated print assembly", 10, "Helvetica-Bold", neutral, True)
        pdf.showPage()
    pdf.save()


if __name__ == "__main__":
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("folder", type=Path)
    args.add_argument("pdf", type=Path)
    config = args.parse_args()
    make(config.folder, config.pdf)
