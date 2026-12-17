"""Synthetic rehearsal only: never reads installer bytes or launches a program."""
import argparse
import sys
from pathlib import Path

from validate_windows_receipt import load_json, validate

STEPS = ("isolated installation", "Explorer drops", "denied/revoked source",
         "same-name revision", "native timings", "active worker cancel",
         "missing provider", "relaunch and uninstall")


def rehearse(fixture, packet):
    if not isinstance(fixture, dict) or fixture.get("synthetic") is not True:
        raise ValueError("synthetic fixture required; actual qualification is not supported")
    if "expected" not in fixture or "observed" not in fixture:
        raise ValueError("admission: expected and observed receipts are required")
    try:
        validate(fixture["expected"], fixture["observed"], packet)
    except ValueError as error:
        raise ValueError(f"admission: {error}") from error
    rows = fixture.get("steps")
    if not isinstance(rows, list):
        raise ValueError("gate 0 (isolated installation): fixture steps are missing")
    for i, name in enumerate(STEPS):
        if i >= len(rows):
            raise ValueError(f"gate {i} ({name}): observation is missing")
        row = rows[i]
        if not isinstance(row, dict) or set(row) != {"gate", "observed"}:
            raise ValueError(f"gate {i} ({name}): malformed observation")
        if type(row["gate"]) is not int or row["gate"] != i:
            raise ValueError(f"gate {i} ({name}): gate missing or out of order")
        if row["observed"] != "pass":
            raise ValueError(f"gate {i} ({name}): expected synthetic pass observation")
    if len(rows) != len(STEPS):
        raise ValueError("unexpected observations after final gate")
    return "Synthetic rehearsal complete. Native qualification is still Unknown."


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("fixture", type=Path)
    p.add_argument("packet", type=Path)
    args = p.parse_args()
    try:
        print(rehearse(load_json(args.fixture), args.packet.read_text(encoding="utf-8")))
    except (OSError, ValueError) as error:
        print(f"STOP: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
