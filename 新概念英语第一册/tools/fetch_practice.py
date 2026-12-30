#!/usr/bin/env python3
"""Fetch the practice resources (drill transcripts, grammar bank, workbook scans)
from the public tingye repository via GitHub API into /tmp/nce1_build/practice_src.
"""
import base64
import concurrent.futures
import json
import os
import urllib.request
from pathlib import Path

REPO = "sonhandle235-ai/tingye"
OUT = Path("/tmp/nce1_build/practice_src")
API = "https://api.github.com/repos/" + REPO

TEXT_FILES = [
    "lessons.js", "translations.js", "grammar.js", "workbook/book1.js",
]


def api_get(path):
    req = urllib.request.Request(API + path, headers={"User-Agent": "nce1-builder"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.load(r)


def download_blob(item):
    path, sha = item
    dest = OUT / path
    if dest.exists() and dest.stat().st_size > 100:
        return path, dest.stat().st_size
    d = api_get("/git/blobs/" + sha)
    data = base64.b64decode(d["content"])
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    return path, len(data)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for f in TEXT_FILES:
        dest = OUT / f
        if dest.exists() and dest.stat().st_size > 1000:
            continue
        d = api_get("/contents/" + f)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(base64.b64decode(d["content"]))
        print("text", f, dest.stat().st_size, flush=True)

    tree = api_get("/git/trees/main?recursive=1")
    wanted = []
    for x in tree["tree"]:
        p = x["path"]
        if x["type"] == "blob" and (p.startswith("workbook/pages/") or
                                    p.startswith("workbook/keys/") or
                                    p.startswith("figures/")):
            wanted.append((p, x["sha"]))
    print("images", len(wanted), flush=True)
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
        res = list(ex.map(download_blob, wanted))
    print("DONE", len(res), "bytes", sum(n for _, n in res), flush=True)


if __name__ == "__main__":
    main()
