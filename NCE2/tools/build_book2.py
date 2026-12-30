#!/usr/bin/env python3
"""Build the offline data package for the NCE Book 2 Android app.

Sources (all fetched from 夸克英语 ncego.com + courseware JSON):
  /tmp/nce2_build/nce2.html           目录页
  /tmp/nce2_build/pages/{id}.html     课程页（讲义笔记 / 复述）
  /tmp/nce2_build/wpages/{id}.html    单词页
  /tmp/nce2_build/cw/nce2/{id}.json   课件（双语课文 / 字幕 / 音频地址）
Audio is transcoded to 64 kbps mono mp3 into assets/audio.
"""
import base64
import concurrent.futures
import hashlib
import html as htmlmod
import json
import os
import re
import socket
import subprocess
import urllib.request
from pathlib import Path

# 本机 IPv6 出网会卡在 SYN_SENT，强制走 IPv4
_orig_getaddrinfo = socket.getaddrinfo


def _ipv4_only(host, port, family=0, type=0, proto=0, flags=0):
    return _orig_getaddrinfo(host, port, socket.AF_INET, type, proto, flags)


socket.getaddrinfo = _ipv4_only
socket.setdefaulttimeout(30)

ROOT = Path(__file__).resolve().parent.parent
BUILD = Path("/tmp/nce2_build")
ASSETS = ROOT / "app/src/main/assets"
DATA = ASSETS / "data"
LESSONS = DATA / "lessons"
IMG_DIR = ASSETS / "img"
AUDIO_DIR = ASSETS / "audio"
RAW_AUDIO = BUILD / "audio_raw"
FFMPEG = Path.home() / "bin/ffmpeg"

TAG_RE = re.compile(r"<(/?)(\w[\w:-]*)\b([^>]*)>", re.I)
ALLOWED_TAGS = {
    "h1", "h2", "h3", "h4", "h5", "h6", "p", "br", "hr", "ul", "ol", "li",
    "blockquote", "strong", "b", "em", "i", "u", "s", "sup", "sub", "abbr",
    "table", "thead", "tbody", "tr", "td", "th", "div", "span", "a", "img",
    "code", "pre", "dl", "dt", "dd", "figure", "figcaption", "small", "mark",
}
DROP_TAGS = {"script", "style", "ins", "form", "input", "button", "svg", "noscript", "iframe", "audio", "video"}


# ---------------------------------------------------------------- text helpers
def strip_tags(s):
    return htmlmod.unescape(re.sub(r"<[^>]+>", "", s)).replace("\xa0", " ").strip()


def clean_attrs(attrs_str, tag):
    pairs = re.findall(r"([\w:-]+)\s*=\s*([\"'])(.*?)\2", attrs_str, re.I | re.S)
    keep = []
    for k, q, v in pairs:
        kl = k.lower()
        if kl == "title" and v.strip():
            keep.append(f'title="{v}"')
        elif kl == "alt":
            keep.append(f'alt="{v}"')
        elif kl == "src" and tag == "img":
            keep.append(f'src="{v}"')
        elif kl == "href" and tag == "a":
            keep.append(f'href="{v}"')
        elif kl in ("colspan", "rowspan"):
            keep.append(f'{kl}="{v}"')
    return (" " + " ".join(keep)) if keep else ""


class Downloader:
    def __init__(self):
        IMG_DIR.mkdir(parents=True, exist_ok=True)
        self.cache = {}

    def image(self, url):
        if not url or not url.startswith("http"):
            return None
        if url in self.cache:
            return self.cache[url]
        ext = os.path.splitext(url.split("?")[0])[1].lower()
        if ext not in (".jpg", ".jpeg", ".png", ".gif", ".webp"):
            ext = ".jpg"
        name = hashlib.md5(url.encode()).hexdigest()[:16] + ext
        dest = IMG_DIR / name
        if not dest.exists():
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(req, timeout=40) as r:
                    dest.write_bytes(r.read())
            except Exception as e:
                print("IMG FAIL", url, e, flush=True)
                self.cache[url] = None
                return None
        self.cache[url] = "img/" + name
        return self.cache[url]


def clean_html(fragment, dl):
    s = fragment
    for tag in DROP_TAGS:
        s = re.sub(rf"<{tag}\b[^>]*>.*?</{tag}>", "", s, flags=re.I | re.S)
        s = re.sub(rf"<{tag}\b[^>]*/?>", "", s, flags=re.I | re.S)
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)

    def img_repl(m):
        tag = m.group(0)
        src = re.search(r'\bsrc="([^"]+)"', tag, re.I)
        if not src:
            return ""
        local = dl.image(src.group(1))
        return f'<img src="{local}" loading="lazy">' if local else ""

    s = re.sub(r"<img\b[^>]*/?>", img_repl, s, flags=re.I | re.S)

    def link_repl(m):
        tag = m.group(0)
        href = re.search(r'\bhref="([^"]+)"', tag, re.I)
        if not href:
            return tag
        u = href.group(1)
        lm = re.match(r"^/lessons/(\d+)(?:#.*)?$", u)
        if lm:
            return f'<a href="#/lesson/{lm.group(1)}">'
        if u.startswith("#"):
            return f'<a href="{u}">'
        return f'<a href="{u}" target="_blank" rel="noopener">'

    s = re.sub(r"<a\b[^>]*>", link_repl, s, flags=re.I)

    def tag_repl(m):
        closing, name, attrs = m.group(1), m.group(2).lower(), m.group(3)
        if name not in ALLOWED_TAGS:
            return ""
        if closing:
            return f"</{name}>"
        if name in ("br", "hr", "img"):
            return f"<{name}{clean_attrs(attrs, name)}>"
        extra = ""
        if name == "span" and "color:" in attrs.lower():
            extra = ' class="accent"'
        return f"<{name}{clean_attrs(attrs, name)}{extra}>"

    s = TAG_RE.sub(tag_repl, s)
    s = re.sub(r"&nbsp;", " ", s)
    s = re.sub(r"[ \t]+", " ", s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.strip()


def extract_divs(source, predicate):
    """Return inner HTML of divs whose attributes match predicate (nesting aware)."""
    out, stack = [], []
    for m in re.finditer(r"<(/?)div\b([^>]*)>", source, re.I):
        closing, attrs_str = m.group(1), m.group(2)
        if not closing:
            attrs = {k.lower(): htmlmod.unescape(v) for k, _, v in
                     re.findall(r"([\w:-]+)\s*=\s*([\"'])(.*?)\2", attrs_str, re.I | re.S)}
            stack.append({"attrs": attrs, "start": m.end(), "match": predicate(attrs)})
        else:
            if not stack:
                continue
            node = stack.pop()
            if node["match"]:
                out.append((node["attrs"], source[node["start"]:m.start()]))
    return out


# ---------------------------------------------------------------- parsers
def parse_catalog():
    s = (BUILD / "nce2.html").read_text(encoding="utf-8")
    items = re.findall(
        r'<a href="(/lessons/\d+)"\s+class="nav-link[^"]*"\s+data-lesson-id="(\d+)">(.*?)</a>(.*?)</li>', s, re.S)
    out = []
    for url, lid, body, tail in items:
        title_m = re.search(r"<span[^>]*>\s*(.*?)\s*</span>", body, re.S)
        raw = title_m.group(1) if title_m else body
        en = htmlmod.unescape(re.sub(r"<[^>]+>", "", re.sub(r"<small.*?</small>", "", raw, flags=re.S))).strip()
        cn_m = re.search(r"<small[^>]*>(.*?)</small>", raw, re.S)
        cn = htmlmod.unescape(re.sub(r"<[^>]+>", "", cn_m.group(1))).strip() if cn_m else ""
        diff = re.search(r"难度：(\d)星", body)
        tags = [htmlmod.unescape(t).strip() for t in re.findall(r'<span class="badge[^"]*">(.*?)</span>', tail, re.S)]
        out.append({"id": int(lid), "title": en, "chinese": cn,
                    "difficulty": int(diff.group(1)) if diff else 1, "tags": tags})
    return out


def parse_words(html_text):
    words = []
    # 版式 A: <h4>word<span> [phonetic] </span><sup>meaning</sup></h4>
    for m in re.finditer(r"<h4>(.*?)</h4>", html_text, re.S):
        blk = m.group(1)
        sp = re.search(r"<span[^>]*>(.*?)</span>", blk, re.S)
        ph = strip_tags(sp.group(1)) if sp else ""
        word = strip_tags(blk[:sp.start()]) if sp else strip_tags(blk)
        rest = blk[sp.end():] if sp else blk
        sups = [strip_tags(x) for x in re.findall(r"<sup[^>]*>(.*?)</sup>", rest, re.S)]
        meaning = " ".join(x for x in sups if x) or strip_tags(rest)
        if word and word[0].isalpha():
            words.append({"w": word, "p": ("/" + ph.strip("/ ") + "/") if ph else "", "m": meaning})
    if words:
        return words
    # 版式 B: <p>word [phonetic] meaning</p>
    blocks = re.findall(r'<div class="words-popover[^"]*"[^>]*>(.*?)</div>', html_text, re.S) or [html_text]
    for p in re.findall(r"<p>(.*?)</p>", "\n".join(blocks), re.S):
        t = strip_tags(p)
        if not t or t.startswith(("【", "A:", "A：", "B:", "B：", "* * *")):
            continue
        m = re.match(r"^([A-Za-z][A-Za-z'’\-\. ]*?)\s*\[([^\]]+)\]\s*(.+)$", t)
        if m:
            words.append({"w": m.group(1).strip(), "p": "/" + m.group(2).strip() + "/", "m": m.group(3).strip()})
    return words


def parse_notes(page_html, dl):
    blocks = extract_divs(page_html, lambda a: "notes-content" in a.get("class", "") and "timeline-body" in a.get("class", ""))
    parts = [clean_html(inner, dl) for _, inner in blocks]
    return "\n".join(p for p in parts if p)


def parse_summary(page_html, dl):
    blocks = extract_divs(page_html, lambda a: a.get("id") == "lesson-summary")
    return clean_html(blocks[0][1], dl) if blocks else ""


def b64_text(v):
    try:
        return base64.b64decode(v).decode("utf-8")
    except Exception:
        return ""


def ts_seconds(t):
    m = re.match(r"^(?:(\d+):)?(\d+(?:\.\d+)?)$", (t or "").strip())
    if not m:
        return None
    return int(m.group(1) or 0) * 60 + float(m.group(2))


def parse_courseware(lid):
    p = BUILD / "cw/nce2" / f"{lid}.json"
    if not p.exists():
        return None
    d = json.loads(p.read_text(encoding="utf-8"))
    c = d["content"]
    text_html = b64_text(c["html_structure"]["content"]).replace('<div class="chinese">', '<div class="cn">')
    subs = json.loads(b64_text(c["subtitles"]["data"]) or "[]")
    media = d.get("metadata", {}).get("media", {})
    return {
        "html": text_html,
        "subs": subs,
        "audioUrl": b64_text(media.get("audio", "")),
        "videoUrl": b64_text(media.get("video", "")),
    }


def build_lines(subs):
    timed = []
    for s in subs:
        sec = ts_seconds(s.get("timestamp"))
        if sec is None:
            continue
        timed.append((sec, (s.get("content") or "").strip(), (s.get("translation") or "").strip()))
    timed.sort(key=lambda x: x[0])
    lines = []
    for i, (sec, en, zh) in enumerate(timed):
        if not en:
            continue
        if i + 1 < len(timed):
            nxt = timed[i + 1][0]
            e = max(sec + 0.8, round(nxt - 0.1, 2))
        else:
            e = round(sec + max(1.5, min(12, len(en) * 0.075)), 2)
        lines.append({"s": round(sec, 2), "e": round(e, 2), "en": en, "zh": zh})
    return lines


def fetch_audio(lid, url):
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    RAW_AUDIO.mkdir(parents=True, exist_ok=True)
    out = AUDIO_DIR / f"{lid}.mp3"
    if out.exists() and out.stat().st_size > 20000:
        return f"audio/{lid}.mp3"
    raw = RAW_AUDIO / f"{lid}.mp3"
    if not raw.exists():
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=120) as r:
                raw.write_bytes(r.read())
        except Exception as e:
            print("AUDIO FAIL", lid, e, flush=True)
            return None
    # 64 kbps mono mp3
    r = subprocess.run([str(FFMPEG), "-y", "-loglevel", "error", "-i", str(raw),
                        "-ac", "1", "-b:a", "64k", str(out)], capture_output=True, text=True)
    if r.returncode != 0 or not out.exists() or out.stat().st_size < 10000:
        print("FFMPEG FAIL", lid, r.stderr[:200], flush=True)
        return None
    return f"audio/{lid}.mp3"


# ---------------------------------------------------------------- main
def main():
    LESSONS.mkdir(parents=True, exist_ok=True)
    dl = Downloader()
    catalog = parse_catalog()
    print("catalog", len(catalog), flush=True)

    all_words, search_index, missing_audio, missing_cw = [], {}, [], []

    def build_one(item):
        import time as _time
        lid = item["id"]
        _t0 = _time.time()
        page = (BUILD / "pages" / f"{lid}.html").read_text(encoding="utf-8")
        wpage = BUILD / "wpages" / f"{lid}.html"
        words = parse_words(wpage.read_text(encoding="utf-8")) if wpage.exists() else []
        _t1 = _time.time()
        notes = parse_notes(page, dl)
        summary = parse_summary(page, dl)
        _t2 = _time.time()
        cw = parse_courseware(lid)
        if cw is None:
            missing_cw.append(lid)
        audio = fetch_audio(lid, cw["audioUrl"]) if cw and cw.get("audioUrl") else None
        _t3 = _time.time()
        if cw and cw.get("audioUrl") and not audio:
            missing_audio.append(lid)
        lines = build_lines(cw["subs"]) if cw else []
        rec = {
            "id": lid,
            "title": item["title"],
            "chinese": item["chinese"],
            "difficulty": item["difficulty"],
            "tags": item["tags"],
            "words": words,
            "notes": notes,
            "summary": summary,
            "courseware": {
                "html": cw["html"] if cw else "",
                "subtitles": [{"t": s.get("timestamp") or "", "en": s.get("content") or "", "zh": s.get("translation") or ""}
                              for s in (cw["subs"] if cw else []) if s.get("timestamp")],
                "audio": audio,
                "videoUrl": cw["videoUrl"] if cw else "",
            } if cw else None,
            "practice": {"lines": lines} if lines else None,
        }
        (LESSONS / f"{lid}.json").write_text(
            json.dumps(rec, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        plain = " ".join([item["title"], item["chinese"]] + item["tags"] +
                         [w["w"] + " " + w["m"] for w in words] +
                         [strip_tags(cw["html"]) if cw else "", strip_tags(notes), strip_tags(summary)])
        search_index[str(lid)] = re.sub(r"\s+", " ", plain)
        for w in words:
            all_words.append({"w": w["w"], "p": w["p"], "m": w["m"], "l": lid})
        print(f"[{lid}] words={len(words)} notes={len(notes)} lines={len(lines)} audio={bool(audio)} t={_t1-_t0:.1f}/{_t2-_t1:.1f}/{_t3-_t2:.1f}", flush=True)
        return lid, len(words), len(notes), len(lines), bool(audio)

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        results = list(ex.map(build_one, catalog))
    print("lessons built", len(results), "words", len(all_words), flush=True)
    print("no courseware", missing_cw, "missing audio", missing_audio, flush=True)
    print("empty lessons", [r[0] for r in results if not r[3]], flush=True)
    print("audio total MB", round(sum(f.stat().st_size for f in AUDIO_DIR.glob("*.mp3")) / 1e6, 1), flush=True)

    idx = {"catalog": catalog, "words": all_words,
           "tags": sorted({t for c in catalog for t in c["tags"]}),
           "book": {
               "title": "新概念英语第二册",
               "en": "Practice and Progress",
               "intro": "《Practice and Progress 实践与进步》为新概念英语第二册，全册 96 课、4 个单元，侧重语法体系与句型操练，词汇量约 1500 词。",
               "source": "https://www.ncego.com/books/nce2",
               "short": "第二册",
               "idOffset": 75,
               "lessonsPerUnit": 1,
           }}
    (DATA / "index.json").write_text(json.dumps(idx, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DATA / "search.json").write_text(json.dumps(search_index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("DONE", flush=True)


if __name__ == "__main__":
    main()