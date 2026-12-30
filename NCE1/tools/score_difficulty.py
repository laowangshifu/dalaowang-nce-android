#!/usr/bin/env python3
"""重算每单元的 1-5 星难度（本地口径，替代抓取来的 ncego 1-9 星）。

三个维度：
  1. 新语法点首现 (mark == 'core')   权重 0.50  —— 决定这一课"要不要认真学"
  2. 课文词数（去掉 Lesson NN 标题与说话人名）  权重 0.30
  3. 语法标签数（catalog.tags）      权重 0.20

加权得到 raw(0-1)，按 raw 排名分位切五档：
  前 20% = 5 星，20-40% = 4 星，40-60% = 3 星，60-80% = 2 星，其余 1 星
写回 assets/data/index.json 的 catalog[].difficulty 与 assets/data/lessons/*.json 的 difficulty。
"""
import json
import re
import glob
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "app/src/main/assets"
INDEX = ASSETS / "data/index.json"
LESSONS = ASSETS / "data/lessons"


def word_count(lesson):
    lines = ((lesson.get("practice") or {}).get("lines") or [])
    out = []
    for ln in lines:
        en = ln.get("en", "")
        if re.match(r"^Lesson\s+\d+", en):
            continue
        en = re.sub(r"^[A-Z][A-Z.\s]{1,20}:", "", en)
        out.append(en)
    return len(re.findall(r"[A-Za-z][A-Za-z'-]*", " ".join(out)))


def norm(vals):
    lo, hi = min(vals), max(vals)
    if hi == lo:
        return [0.0 for _ in vals]
    return [(v - lo) / (hi - lo) for v in vals]


def main():
    idx = json.load(open(INDEX, encoding="utf-8"))
    cat = {c["id"]: c for c in idx["catalog"]}

    rows = []
    for f in sorted(glob.glob(str(LESSONS / "*.json")), key=lambda p: int(os.path.basename(p)[:-5])):
        d = json.load(open(f, encoding="utf-8"))
        lid = d.get("id", 0)
        if lid <= 1:
            continue
        c = cat.get(lid, {})
        rows.append({
            "id": lid,
            "lesson": (lid - 1) * 2 - 1,
            "core": 1 if c.get("mark") == "core" else 0,
            "mark": c.get("mark", ""),
            "wc": word_count(d),
            "tags": len(c.get("tags") or []),
            "path": f,
        })

    wn = norm([r["wc"] for r in rows])
    tn = norm([r["tags"] for r in rows])
    for r, a, b in zip(rows, wn, tn):
        r["raw"] = 0.50 * r["core"] + 0.30 * a + 0.20 * b

    order = sorted(rows, key=lambda r: (-r["raw"], r["id"]))
    n = len(order)
    for i, r in enumerate(order):
        p = i / n
        r["star"] = 5 if p < 0.20 else 4 if p < 0.40 else 3 if p < 0.60 else 2 if p < 0.80 else 1
        # 与目录标注对齐：精读课不低于 4 星，可跳课不高于 3 星，避免两个标记互相打架
        if r["core"]:
            r["star"] = max(r["star"], 4)
        elif r["mark"] == "skip":
            r["star"] = min(r["star"], 3)

    # 写回
    for r in rows:
        c = cat.get(r["id"])
        if c is not None:
            c["difficulty"] = r["star"]
        d = json.load(open(r["path"], encoding="utf-8"))
        d["difficulty"] = r["star"]
        json.dump(d, open(r["path"], "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    if 1 in cat:
        cat[1]["difficulty"] = 1
    json.dump(idx, open(INDEX, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

    # 报表
    rows.sort(key=lambda r: r["id"])
    print("id  L    精读 词数 tags  raw   星")
    for r in rows:
        print("%2d L%-3d %s %4d %4d %.3f %s" % (
            r["id"], r["lesson"], "★" if r["core"] else "·", r["wc"], r["tags"], r["raw"], "★" * r["star"]))
    from collections import Counter
    print("\n星数分布:", sorted(Counter(r["star"] for r in rows).items()))
    print("精读课星级:", sorted(Counter(r["star"] for r in rows if r["core"]).items()))
    print("可跳课星级:", sorted(Counter(r["star"] for r in rows if r["mark"] == "skip").items()))
    print("通读课星级:", sorted(Counter(r["star"] for r in rows if r["mark"] == "").items()))


if __name__ == "__main__":
    main()
