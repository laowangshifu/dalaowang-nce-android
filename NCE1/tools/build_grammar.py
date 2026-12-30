#!/usr/bin/env python3
"""Build assets/data/grammar.json (115 grammar units) from the per-lesson
practice.grammar blocks that already ship inside data/lessons/*.json.

Output layout:
  {"units": [{"u": 1, "title": "...", "lines": ["## 1.1 ...", "1. ..."]}]}
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LESSONS = ROOT / "app/src/main/assets/data/lessons"
OUT = ROOT / "app/src/main/assets/data/grammar.json"


def parse_block(lines):
    """Split a lesson's grammar lines into {unit: [lines]}."""
    blocks, cur = {}, None
    for line in lines:
        if line.startswith("## "):
            m = re.match(r"## (\d+)\.", line)
            cur = int(m.group(1)) if m else None
            if cur is None:
                continue
            blocks.setdefault(cur, []).append(line)
        elif cur is not None:
            blocks[cur].append(line)
    return blocks


def main():
    units = {}
    for f in sorted(LESSONS.glob("*.json"), key=lambda p: int(p.stem)):
        d = json.loads(f.read_text(encoding="utf-8"))
        p = d.get("practice") or {}
        for u, lines in parse_block(p.get("grammar") or []).items():
            if u in units:
                # keep the longer copy if a unit shows up twice
                if len(lines) > len(units[u]):
                    units[u] = (lines, d["id"])
            else:
                units[u] = (lines, d["id"])

    out = []
    for u in sorted(units):
        lines, lesson = units[u]
        title = re.sub(r"^[\d.]+\s*", "", lines[0][3:]).strip()
        out.append({"u": u, "l": lesson, "title": title, "lines": lines})
    OUT.write_text(json.dumps({"units": out}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    items = sum(1 for x in out for l in x["lines"] if re.match(r"^\d+\. ", l))
    secs = sum(1 for x in out for l in x["lines"] if l.startswith("## "))
    print("units", len(out), "sections", secs, "items", items, "bytes", OUT.stat().st_size)


if __name__ == "__main__":
    main()