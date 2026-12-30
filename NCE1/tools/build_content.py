#!/usr/bin/env python3
"""Build the offline data package for the NCE Book 1 Android app.

Sources:
  - Local NAS folder: JSON courseware (bilingual text, subtitles, audio/video URLs)
  - ncego.com: catalog metadata, vocabulary, structured lesson notes, study guide
"""
import base64
import concurrent.futures
import hashlib
import html as htmlmod
import json
import os
import re
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import practice_data

BUILD = Path("/tmp/nce1_build")
PAGES = BUILD / "pages"
ASSETS = Path(__file__).resolve().parent.parent / "app/src/main/assets"
DATA = ASSETS / "data"
IMG_DIR = ASSETS / "img"
AUDIO_DIR = ASSETS / "audio"

NAS = Path("/Volumes/各类学习材料/英语学习材料/2026英语正在学习/新概念英语")
JSON_DIR = NAS / "新概念英语1-4 josn课文" / "nce1"

DIV_RE = re.compile(r"<(/?)div\b([^>]*)>", re.I)
TAG_RE = re.compile(r"<(/?)(\w[\w:-]*)\b([^>]*)>", re.I)
ALLOWED_TAGS = {
    "h1", "h2", "h3", "h4", "h5", "h6", "p", "br", "hr", "ul", "ol", "li",
    "blockquote", "strong", "b", "em", "i", "u", "s", "sup", "sub", "abbr",
    "table", "thead", "tbody", "tr", "td", "th", "div", "span", "a", "img",
    "code", "pre", "dl", "dt", "dd", "figure", "figcaption", "small", "mark",
}
DROP_TAGS = {"script", "style", "ins", "form", "input", "button", "svg", "noscript", "iframe", "audio"}


def div_attr(attr_str, name):
    m = re.search(rf"\b{name}\s*=\s*([\"'])(.*?)\1", attr_str, re.I | re.S)
    return htmlmod.unescape(m.group(2)) if m else None


def extract_divs(source, predicate):
    """Return list of (attrs_dict, inner_html) for divs matching predicate, preserving nesting."""
    out = []
    stack = []
    for m in DIV_RE.finditer(source):
        closing, attrs_str = m.group(1), m.group(2)
        if not closing:
            attrs = {k.lower(): htmlmod.unescape(v) for k, _, v in
                     re.findall(r"([\w:-]+)\s*=\s*([\"'])(.*?)\2", attrs_str, re.I | re.S)}
            stack.append({"attrs": attrs, "start": m.end()})
            if predicate(attrs):
                stack[-1]["match"] = True
        else:
            if not stack:
                continue
            node = stack.pop()
            if node.get("match"):
                out.append((node["attrs"], source[node["start"]:m.start()]))
    return out


def clean_attrs(attrs_str, tag):
    """Return cleaned attribute string, keeping only safe attributes."""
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


def clean_html(fragment, downloader):
    """Convert website HTML fragment into compact offline-safe HTML."""
    s = fragment
    # Remove drop-tag blocks
    for tag in DROP_TAGS:
        s = re.sub(rf"<{tag}\b[^>]*>.*?</{tag}>", "", s, flags=re.I | re.S)
        s = re.sub(rf"<{tag}\b[^>]*/?>", "", s, flags=re.I | re.S)
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)

    # Replace video blocks with external link + poster image
    def video_repl(m):
        block = m.group(0)
        src = re.search(r'<source[^>]+src="([^"]+)"', block, re.I)
        poster = re.search(r'\bposter="([^"]+)"', block, re.I)
        url = src.group(1) if src else ""
        img = ""
        if poster:
            local = downloader.image(poster.group(1))
            if local:
                img = f'<img src="{local}" alt="视频封面" loading="lazy">'
        return (f'<div class="video-card"><a href="{htmlmod.escape(url, quote=True)}" '
                f'target="_blank" rel="noopener">▶ 观看视频讲解（外链，需联网）</a>{img}</div>')

    s = re.sub(r"<video\b[^>]*>.*?</video>", video_repl, s, flags=re.I | re.S)
    s = re.sub(r"<video\b[^>]*/?>", "", s, flags=re.I | re.S)

    # Download images and rewrite src
    def img_repl(m):
        tag = m.group(0)
        src = re.search(r'\bsrc="([^"]+)"', tag, re.I)
        if not src:
            return ""
        local = downloader.image(src.group(1))
        if not local:
            return ""
        title = re.search(r'\btitle="([^"]*)"', tag, re.I)
        alt = re.search(r'\balt="([^"]*)"', tag, re.I)
        return (f'<img src="{local}" loading="lazy"'
                + (f' alt="{alt.group(1)}"' if alt else "")
                + (f' title="{title.group(1)}"' if title else "") + ">")

    s = re.sub(r"<img\b[^>]*/?>", img_repl, s, flags=re.I | re.S)

    # Rewrite internal site links; mark external links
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
        if u.startswith("http"):
            return f'<a href="{u}" target="_blank" rel="noopener">'
        return "<a>"

    s = re.sub(r"<a\b[^>]*>", link_repl, s, flags=re.I)

    # Filter tags and strip attributes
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


def strip_text(s):
    s = re.sub(r"<[^>]+>", " ", s)
    return htmlmod.unescape(re.sub(r"\s+", " ", s)).strip()


class Downloader:
    def __init__(self):
        IMG_DIR.mkdir(parents=True, exist_ok=True)
        AUDIO_DIR.mkdir(parents=True, exist_ok=True)
        self.cache = {}

    def _fetch(self, url, dest):
        if dest.exists() and dest.stat().st_size > 100:
            return True
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=40) as r:
                data = r.read()
            dest.write_bytes(data)
            return len(data) > 100
        except Exception as e:
            print("DOWNLOAD FAIL", url, e, flush=True)
            return False

    def image(self, url):
        if not url or not url.startswith("http"):
            return None
        if url not in self.cache:
            ext = os.path.splitext(url.split("?")[0])[1].lower()
            if ext not in (".jpg", ".jpeg", ".png", ".gif", ".webp"):
                ext = ".jpg"
            name = hashlib.md5(url.encode()).hexdigest()[:16] + ext
            dest = IMG_DIR / name
            if self._fetch(url, dest):
                self.cache[url] = "img/" + name
            else:
                self.cache[url] = None
        return self.cache[url]

    def audio(self, url, lesson_id):
        dest = AUDIO_DIR / f"{lesson_id}.mp3"
        if not dest.exists() and url:
            if not self._fetch(url, dest):
                return None
        return f"audio/{lesson_id}.mp3" if dest.exists() else None


def parse_catalog():
    s = (BUILD / "nce1.html").read_text(encoding="utf-8")
    items = re.findall(
        r'<a href="(/lessons/\d+)"\s+class="nav-link[^"]*"\s+data-lesson-id="(\d+)">(.*?)</a>(.*?)</li>',
        s, re.S)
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


def parse_words(page_html, downloader):
    blocks = extract_divs(page_html, lambda a: "word-item" in a.get("class", ""))
    words = []
    for attrs, inner in blocks:
        a = re.search(r"<h4[^>]*>.*?<a[^>]*>(.*?)</a>", inner, re.S | re.I)
        if not a:
            continue
        word = strip_text(a.group(1))
        key = bool(re.search(r'class="text-danger"[^>]*>\s*\*', inner))
        small = re.search(r'<small class="text-body-secondary">(.*?)</small>', inner, re.S)
        phonetic = strip_text(small.group(1)) if small else ""
        # remaining text after </small>
        rest = inner[small.end():] if small else inner
        meaning = strip_text(rest)
        meaning = re.sub(r"^\s*\*\s*", "", meaning)
        words.append({"w": word, "p": phonetic, "m": meaning, "key": key})
    return words


def parse_notes(page_html, downloader):
    sections = extract_divs(page_html, lambda a: "notes-content" in a.get("class", ""))
    parts = []
    for attrs, inner in sections:
        c = clean_html(inner, downloader)
        if c:
            parts.append(c)
    return "\n".join(parts)


def parse_summary(page_html, downloader):
    blocks = extract_divs(page_html, lambda a: a.get("id") == "lesson-summary")
    if blocks:
        return clean_html(blocks[0][1], downloader)
    return ""


def parse_courseware(lesson_id):
    """Local JSON courseware -> bilingual text, subtitles, media URLs."""
    if lesson_id <= 1:
        return None
    # 资源编码 lesson_id：2 对应 001&002，3 对应 003&004，4 对应 005&006……
    # 即单元起始 Lesson 号 num = 2*lesson_id - 3（不是按奇偶取 lesson_id / lesson_id-1）
    num = 2 * lesson_id - 3  # id 2 => 001&002, id 3 => 003&004
    p = JSON_DIR / f"{num:03d}&{num+1:03d}.json"
    if not p.exists():
        return None
    d = json.loads(p.read_text(encoding="utf-8"))
    content = d["content"]
    html_b64 = content["html_structure"]["content"]
    text_html = base64.b64decode(html_b64).decode("utf-8")
    # Simple bilingual formatting
    text_html = re.sub(r'<div class="chinese">', '<div class="cn">', text_html)
    subs = json.loads(base64.b64decode(content["subtitles"]["data"]).decode("utf-8"))
    media = d["metadata"].get("media", {})
    audio_url = base64.b64decode(media["audio"]).decode() if media.get("audio") else ""
    video_url = base64.b64decode(media["video"]).decode() if media.get("video") else ""
    return {
        "html": text_html,
        "subtitles": [{"t": s.get("timestamp") or "", "en": s.get("content") or "", "zh": s.get("translation") or ""}
                      for s in subs],
        "audioUrl": audio_url,
        "videoUrl": video_url,
    }


def main():
    DATA.mkdir(parents=True, exist_ok=True)
    (DATA / "lessons").mkdir(parents=True, exist_ok=True)
    dl = Downloader()
    catalog = parse_catalog()
    sources = practice_data.prepare_sources()
    n_img = practice_data.copy_images()
    print("catalog", len(catalog), "practice images", n_img, flush=True)

    all_words = []
    search_index = {}
    missing = []

    def build_one(item):
        lid = item["id"]
        page = (PAGES / f"{lid}.html").read_text(encoding="utf-8")
        words = parse_words(page, dl)
        notes = parse_notes(page, dl)
        summary = parse_summary(page, dl)
        cw = parse_courseware(lid)
        if cw is None:
            old = DATA / "lessons" / f"{lid}.json"
            if old.exists():
                cw = json.loads(old.read_text(encoding="utf-8")).get("courseware")
        audio = dl.audio(cw.get("audioUrl") if cw else None, lid)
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
                "subtitles": cw["subtitles"] if cw else [],
                "audio": audio,
                "videoUrl": cw["videoUrl"] if cw else "",
            } if cw else None,
            "practice": practice_data.build_practice(lid, sources) if lid > 1 else None
        }
        (DATA / "lessons" / f"{lid}.json").write_text(
            json.dumps(rec, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        plain = " ".join([item["title"], item["chinese"]] + item["tags"] +
                         [w["w"] + " " + w["m"] for w in words] +
                         [strip_text(cw["html"]) if cw else ""] +
                         [strip_text(notes), strip_text(summary)])
        search_index[str(lid)] = plain
        for w in words:
            all_words.append({"w": w["w"], "p": w["p"], "m": w["m"], "l": lid})
        return lid, len(words), len(notes), bool(audio)

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as ex:
        results = list(ex.map(build_one, catalog))
    for r in results:
        if not r[3]:
            missing.append(r[0])
    print("words", len(all_words), "missing audio", missing, flush=True)
    # dedupe words by (word, lesson)
    idx = {"catalog": catalog, "words": all_words,
           "tags": sorted({t for c in catalog for t in c["tags"]}),
           "book": {
               "title": "新概念英语第一册",
               "en": "First Things First",
               "intro": "《First Things First 英语初阶》面向英语初学者，覆盖语音语调、基础词汇（约1000词）、基础语法、阅读与听力。全册144课，72个双课单元。",
               "source": "https://www.ncego.com/books/nce1",
           }}
    (DATA / "index.json").write_text(json.dumps(idx, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    (DATA / "search.json").write_text(json.dumps(search_index, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print("DONE", flush=True)


if __name__ == "__main__":
    main()
