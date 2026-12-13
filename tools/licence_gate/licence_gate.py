"""Fail-closed licence gate for third-party terrain catalogs.

No licence is ever inferred from price ("Free" != permissive). Missing or
unrecognised licences hold derivative export and redistribution.
This is tooling, not legal advice.
"""
from __future__ import annotations
import argparse, csv, json, re, sys
from collections import Counter
from dataclasses import dataclass, asdict
from pathlib import Path

LICENCE_FIELDS = ("licence", "licence_source_url", "licence_verified_at", "licence_notes")
OPERATIONS = ("personal_use", "derivative_export", "redistribution", "commercial_use")

@dataclass(frozen=True)
class Decision:
    operation: str; allowed: bool; status: str; reason: str; obligations: tuple[str, ...] = ()

def normalise(raw: object) -> str:
    s = re.sub(r"\s+", " ", str(raw or "").strip().upper())
    s = s.replace("CREATIVE COMMONS", "CC").replace("_", "-")
    if s.startswith("CC"):
        s = "CC-" + re.sub(r"[ -]+", "-", s[2:].strip(" -"))
    return s.rstrip(".")

def classify(raw: object) -> dict:
    """Return flags for a licence string; unknown is explicit, never permissive."""
    s = normalise(raw)
    if s in ("", "UNKNOWN", "NONE", "N/A", "UNVERIFIED", "TBD"):
        return {"known": False, "family": "unknown", "nd": False, "nc": False, "sa": False, "by": False}
    if s in ("CC0", "CC-0", "PUBLIC DOMAIN", "PD", "UNLICENSE") or s.startswith("CC0-"):
        return {"known": True, "family": "cc0", "nd": False, "nc": False, "sa": False, "by": False}
    m = re.fullmatch(r"CC-((?:BY|NC|ND|SA)(?:-(?:BY|NC|ND|SA))*)(?:-(\d\.\d))?", s)
    if m:
        parts = m.group(1).split("-")
        return {"known": True, "family": "cc", "nd": "ND" in parts, "nc": "NC" in parts,
                "sa": "SA" in parts, "by": "BY" in parts}
    if s in ("MIT", "APACHE-2.0", "BSD-2-CLAUSE", "BSD-3-CLAUSE"):
        return {"known": True, "family": "permissive", "nd": False, "nc": False, "sa": False, "by": True}
    # Proprietary / all-rights-reserved / platform terms: known, restrictive.
    if any(k in s for k in ("PROPRIETARY", "ALL RIGHTS RESERVED", "PERSONAL USE ONLY", "STANDARD DIGITAL")):
        return {"known": True, "family": "proprietary", "nd": True, "nc": True, "sa": False, "by": False}
    return {"known": False, "family": "unrecognised", "nd": False, "nc": False, "sa": False, "by": False}

def decide(row: dict, operation: str) -> Decision:
    if operation not in OPERATIONS:
        raise ValueError(f"unknown operation {operation!r}; expected {OPERATIONS}")
    licence = row.get("licence") or row.get("license")
    c = classify(licence)
    verified = bool(str(row.get("licence_verified_at") or "").strip()) and \
               bool(str(row.get("licence_source_url") or "").strip())
    obligations = []
    if c["by"]: obligations.append("attribution: preserve creator + source URL")
    if c["sa"]: obligations.append("share-alike: derivatives under same licence")
    if c["nc"]: obligations.append("non-commercial only")
    if not c["known"]:
        if operation == "personal_use":
            return Decision(operation, True, "warn",
                f"licence {licence!r} unknown/unrecognised; personal use not gated, verify before sharing", tuple(obligations))
        return Decision(operation, False, "hold",
            f"licence {licence!r} unknown/unrecognised; fail-closed hold on {operation}", tuple(obligations))
    if operation in ("derivative_export", "redistribution", "commercial_use") and not verified:
        return Decision(operation, False, "hold",
            "licence recorded but not verified (need licence_source_url + licence_verified_at)", tuple(obligations))
    if c["nd"] and operation == "derivative_export":
        return Decision(operation, False, "block",
            "NoDerivatives/proprietary: processed/kitbashed export blocked", tuple(obligations))
    if c["family"] == "proprietary" and operation in ("redistribution", "commercial_use"):
        return Decision(operation, False, "block", "proprietary terms: no redistribution/commercial use", tuple(obligations))
    if c["nd"] and operation == "redistribution":
        # ND permits verbatim sharing in principle, but this project does not
        # redistribute third-party meshes; keep the stricter project gate.
        return Decision(operation, False, "block",
            "project policy: no redistribution of ND/proprietary third-party meshes", tuple(obligations))
    if c["nc"] and operation == "commercial_use":
        return Decision(operation, False, "block", "NonCommercial licence", tuple(obligations))
    return Decision(operation, True, "allow", f"{normalise(licence)} permits {operation}", tuple(obligations))

def audit(rows: list[dict], operation: str) -> dict:
    decisions = []
    for r in rows:
        d = decide(r, operation)
        decisions.append({"id": r.get("id", ""), "name": r.get("name", ""),
                          "licence": r.get("licence") or r.get("license") or "", **asdict(d)})
    return {"operation": operation, "total": len(rows),
            "by_status": dict(Counter(d["status"] for d in decisions)),
            "by_licence": dict(Counter(normalise(d["licence"]) or "UNKNOWN" for d in decisions)),
            "missing_licence_field": sum(1 for r in rows if "licence" not in r and "license" not in r),
            "decisions": decisions}

def migrate(rows: list[dict]) -> list[dict]:
    """Add licence fields defaulting to 'unknown'. Never invents a licence."""
    out = []
    for r in rows:
        n = dict(r)
        n.setdefault("licence", n.pop("license", "unknown") or "unknown")
        for f in LICENCE_FIELDS[1:]:
            n.setdefault(f, "")
        out.append(n)
    return out

def load(path: Path) -> list[dict]:
    if path.suffix.lower() == ".csv":
        with path.open(newline="", encoding="utf-8") as fh: return list(csv.DictReader(fh))
    data = json.loads(path.read_text(encoding="utf-8"))
    if isinstance(data, dict):
        for k in ("items", "models", "catalog", "rows"):
            if isinstance(data.get(k), list): return data[k]
        raise ValueError("JSON object has no items/models/catalog/rows list")
    return data

def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("catalog", type=Path)
    p.add_argument("--operation", choices=OPERATIONS, default="derivative_export")
    p.add_argument("--strict", action="store_true", help="exit 1 if any row is held/blocked")
    p.add_argument("--migrate-out", type=Path, help="write catalog JSON with licence fields added (unknown default)")
    p.add_argument("--json", action="store_true", help="emit full JSON report")
    a = p.parse_args(argv)
    rows = load(a.catalog)
    if a.migrate_out:
        a.migrate_out.write_text(json.dumps(migrate(rows), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"migrated {len(rows)} rows -> {a.migrate_out} (licences default 'unknown', none invented)")
    report = audit(rows, a.operation)
    if a.json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    else:
        print(f"{a.catalog}: {report['total']} rows, operation={a.operation}, "
              f"status={report['by_status']}, missing_licence_field={report['missing_licence_field']}")
        print(f"licences: {report['by_licence']}")
        for d in report["decisions"]:
            if d["status"] in ("hold", "block"):
                print(f"  {d['status'].upper()} {d['id']} {d['name'][:60]} — {d['reason']}")
    bad = report["by_status"].get("hold", 0) + report["by_status"].get("block", 0)
    return 1 if (a.strict and bad) else 0

if __name__ == "__main__":
    sys.exit(main())
