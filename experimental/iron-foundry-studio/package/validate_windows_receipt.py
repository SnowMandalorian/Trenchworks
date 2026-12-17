"""Offline identity comparison only. No executable is opened or launched."""
import argparse
import json
import re
import sys
from pathlib import Path

FILENAME = "Iron-Foundry-Studio-Setup-x64.exe"
FIELDS = {"filename", "sha256", "size", "source_commit", "source_tree"}
GATES = ("snapshot", "explorer", "denied", "same basename", "cold launches",
         "cancel", "omit", "uninstall")
DIGEST = re.compile(r"[0-9a-fA-F]{64}")
GIT_ID = re.compile(r"[0-9a-fA-F]{40}")


def checked_receipt(label, data):
    if not isinstance(data, dict) or set(data) != FIELDS:
        raise ValueError(f"{label}: missing or unexpected receipt field")
    if data["filename"] != FILENAME:
        raise ValueError(f"{label}: filename must be exactly {FILENAME}")
    if type(data["size"]) is not int or data["size"] <= 0:
        raise ValueError(f"{label}: size must be a positive integer in bytes")
    for field, pattern in (("sha256", DIGEST), ("source_commit", GIT_ID), ("source_tree", GIT_ID)):
        if not isinstance(data[field], str) or not pattern.fullmatch(data[field]):
            raise ValueError(f"{label}: invalid {field}")
    return {k: v.lower() if k in {"sha256", "source_commit", "source_tree"} else v
            for k, v in data.items()}


def validate(expected, observed, packet):
    left = checked_receipt("trusted expected", expected)
    right = checked_receipt("independently observed", observed)
    for key in sorted(FIELDS):
        if left[key] != right[key]:
            raise ValueError(f"receipt mismatch: {key}")
    if FILENAME not in packet or "Exact installer admission" not in packet:
        raise ValueError("packet missing exact installer admission")
    rows = {}
    for line in packet.splitlines():
        match = re.fullmatch(r"\|\s*(\d+)\s*/\s*([1-9]\d*) min\s*\|([^|]+)\|([^|]+)\|", line)
        if match:
            number, _, evidence, rollback = match.groups()
            gate = int(number)
            if gate in rows or gate not in range(len(GATES)):
                raise ValueError(f"packet duplicate or unexpected gate {gate}")
            if GATES[gate] not in evidence.lower() or not rollback.strip() or rollback.strip() in ("-", "TBD"):
                raise ValueError(f"packet incomplete evidence or rollback for gate {gate}")
            rows[gate] = evidence
    if list(rows) != list(range(len(GATES))):
        raise ValueError("packet gates missing or out of order")


def load_json(path):
    def unique(pairs):
        out = {}
        for key, value in pairs:
            if key in out:
                raise ValueError(f"duplicate JSON key: {key}")
            out[key] = value
        return out
    return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("expected", type=Path, help="independent trusted release receipt")
    parser.add_argument("observed", type=Path, help="receipt based on locally observed identity")
    parser.add_argument("packet", type=Path, help="Windows sitting plan Markdown")
    args = parser.parse_args()
    try:
        if args.expected.samefile(args.observed):
            raise ValueError("expected and observed receipts must be separate files")
        validate(load_json(args.expected), load_json(args.observed),
                 args.packet.read_text(encoding="utf-8"))
    except (OSError, ValueError) as error:
        print(f"REFUSE: {error}", file=sys.stderr)
        return 1
    print("Identity and packet structure match. This does not authorize launch or qualify Windows.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
