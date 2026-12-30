#!/usr/bin/env python3
"""Build the offline practice data (intensive listening, grammar bank, workbook)
from the public tingye repository materials and attach it to lesson JSON records.

Source layout (extracted from https://codeload.github.com/sonhandle235-ai/tingye/zip/refs/heads/main):
  lessons.js, translations.js, grammar.js, workbook/book1.js,
  workbook/pages/*.png, workbook/keys/*.png, workbook/questions/*.png, figures/*.jpg
"""
import json
import re
import shutil
import subprocess
from pathlib import Path

SRC = Path("/tmp/ty_unzip/tingye-main")
ASSETS = Path(__file__).resolve().parent.parent / "app/src/main/assets"
WORKBOOK_DIR = ASSETS / "workbook"
FIGURE_DIR = ASSETS / "figures"

_cache = {}


def _load(name):
    if name in _cache:
        return _cache[name]
    text = (SRC / name).read_text(encoding="utf-8")
    m = re.search(r"const\s+\w+\s*=\s*(.*?);?\s*$", text, re.S)
    body = m.group(1).strip()
    if body.startswith("["):
        body = re.sub(r",\s*\]", "]", body)
        val = json.loads(body)
    elif body.startswith("`"):
        val = body[1:body.rfind("`")]
    else:
        raise ValueError("unexpected source format: " + name)
    _cache[name] = val
    return val


def unit_start(i):
    """Map lesson index (0..71) to Cambridge workbook unit range (1..115)."""
    return 1 + (i * 115) // 72


def prepare_sources():
    lessons = _load("lessons.js")
    trans = _load("translations.js")
    bank = _load("grammar.js").splitlines()
    workbook = _load("workbook/book1.js")
    assert len(lessons) == len(trans) == len(workbook) == 72
    return lessons, trans, bank, workbook


def grammar_lines(bank, first, last):
    """Return contiguous grammar-bank lines belonging to units [first, last]."""
    start = None
    end = None
    for idx, line in enumerate(bank):
        if line.startswith("## "):
            unit = int(line[3:].split(".")[0])
            if unit >= first and start is None:
                start = idx
            elif unit > last:
                end = idx
                break
    if start is None:
        return []
    return bank[start:end if end is not None else len(bank)]


def build_practice(lesson_id, sources):
    """lesson_id 2..73 -> index 0..71 (Lesson 1&2 .. 143&144)."""
    lessons, trans, bank, workbook = sources
    i = lesson_id - 2
    lines = []
    for j, ln in enumerate(lessons[i]["lines"][:-2]):  # drop YouZack anti-copy markers
        s = round(float(ln["StartTime"]), 2)
        e = round(float(ln["EndTime"]), 2)
        if s > 3600 or e > 3600:
            continue
        if e < s:
            e = s
        lines.append({"s": s, "e": e, "en": ln["Value"],
                      "zh": trans[i][j] if j < len(trans[i]) else ""})
    for j, ln in enumerate(lines):
        if ln["e"] - ln["s"] > 20 or ln["e"] <= ln["s"]:
            nxt = lines[j + 1]["s"] if j + 1 < len(lines) else ln["s"] + 5
            ln["e"] = round(max(ln["s"] + 1, min(nxt - 0.1, ln["s"] + 15)), 2)
    first, last = unit_start(i), unit_start(i + 1) - 1
    return {
        "lines": lines,
        "grammar": grammar_lines(bank, first, last),
        "wb": workbook[i],
        "unit": [first, last],
    }


def _copy_images(src, dst, resize_max=None):
    if not src.exists():
        return 0
    dst.mkdir(parents=True, exist_ok=True)
    count = 0
    for f in sorted(src.iterdir()):
        if not f.is_file():
            continue
        out = dst / f.name
        if resize_max:
            if not out.exists():
                shutil.copy2(f, out)
            subprocess.run(["sips", "-Z", str(resize_max), "-s", "format", "jpeg",
                            "-s", "formatOptions", "78", str(out), "--out", str(out)],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, check=False)
        else:
            if not out.exists() or out.stat().st_size != f.stat().st_size:
                shutil.copy2(f, out)
        count += 1
    return count


def copy_images():
    n = 0
    for sub, resize in (("workbook/pages", None), ("workbook/keys", None),
                        ("workbook/questions", None), ("figures", 900)):
        n += _copy_images(SRC / sub, ASSETS / sub, resize)
    return n
