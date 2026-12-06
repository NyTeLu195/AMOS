"""
md2pdf – chuyển tài liệu Markdown (docs/overview) sang PDF, có quản lý phiên bản.

Không cần cài thêm thư viện: chỉ dùng Python chuẩn + Chrome/Edge có sẵn trên máy.

Lệnh:
  python tools/docs-pdf/md2pdf.py build [tệp.md ...] [--draft]
      Xuất PDF. Không ghi tệp nào thì xuất mọi tài liệu có doc_id trong docs/overview.
      --draft : xuất bản nháp (có chữ "BẢN NHÁP", tên tệp có _draft), không ghi vào sổ phiên bản.
  python tools/docs-pdf/md2pdf.py check [tệp.md ...]
      Chỉ kiểm tra phiên bản, không xuất PDF.
  python tools/docs-pdf/md2pdf.py bump <tệp.md> --note "nội dung thay đổi" [--major]
      Tăng phiên bản (1.0 -> 1.1, hoặc --major: 1.3 -> 2.0), đặt ngày hôm nay,
      thêm một dòng vào bảng "Lịch sử phiên bản tài liệu".

Quy tắc phiên bản (sổ: docs/overview/versions.json):
  - Mỗi lần build chính thức, hệ thống ghi lại dấu vân tay (sha256) của nội dung theo phiên bản.
  - Sửa nội dung mà không tăng phiên bản thì build bị từ chối (dùng --draft để xem thử).
  - Phiên bản mới phải lớn hơn mọi phiên bản đã phát hành và phải có dòng trong bảng lịch sử.
  - PDF đặt tên theo phiên bản nên các bản cũ được giữ nguyên trong docs/overview/pdf.
"""
from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs" / "overview"
OUT = DOCS / "pdf"
MANIFEST = DOCS / "versions.json"
STYLE = Path(__file__).with_name("style.css")
HISTORY_HEADING = "Lịch sử phiên bản tài liệu"

BROWSERS = [
    os.environ.get("AMOS_PDF_BROWSER", ""),
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]


class DocError(Exception):
    pass


# --------------------------------------------------------------------------- tài liệu

class Doc:
    def __init__(self, path: Path):
        self.path = path
        self.text = path.read_text(encoding="utf-8").replace("\r\n", "\n")
        m = re.match(r"---\n(.*?)\n---\n", self.text, re.S)
        if not m:
            raise DocError(f"{path.name}: thiếu phần đầu (front matter) giữa hai dòng ---")
        self.meta = {}
        for line in m.group(1).splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                self.meta[k.strip()] = v.strip()
        self.body = self.text[m.end():]
        for key in ("title", "doc_id", "version", "date"):
            if not self.meta.get(key):
                raise DocError(f"{path.name}: front matter thiếu '{key}'")
        if not re.fullmatch(r"\d+\.\d+", self.meta["version"]):
            raise DocError(f"{path.name}: version phải dạng số.số (ví dụ 1.0), đang là '{self.meta['version']}'")
        try:
            dt.date.fromisoformat(self.meta["date"])
        except ValueError:
            raise DocError(f"{path.name}: date phải dạng YYYY-MM-DD, đang là '{self.meta['date']}'")

    @property
    def doc_id(self): return self.meta["doc_id"]

    @property
    def version(self): return self.meta["version"]

    @property
    def date_vn(self):
        return dt.date.fromisoformat(self.meta["date"]).strftime("%d/%m/%Y")

    @property
    def fingerprint(self):
        return hashlib.sha256(self.text.encode("utf-8")).hexdigest()

    def pdf_name(self, draft=False):
        slug = re.sub(r"^\d+-", "", self.path.stem)
        return f"{self.doc_id}_{slug}_v{self.version}{'_draft' if draft else ''}.pdf"

    def history_versions(self):
        """Các phiên bản ghi ở cột đầu bảng lịch sử."""
        idx = self.body.find("# " + HISTORY_HEADING)
        if idx < 0:
            return []
        rows = [l for l in self.body[idx:].splitlines() if l.startswith("|")]
        return [cells[0] for cells in (split_row(r) for r in rows[2:]) if cells]


def vkey(v: str):
    a, b = v.split(".")
    return int(a), int(b)


def find_docs(paths):
    if paths:
        return [Doc(Path(p).resolve()) for p in paths]
    docs = []
    for p in sorted(DOCS.glob("*.md")):
        if p.name.upper() in ("README.MD", "CHANGELOG.MD"):
            continue
        if p.read_text(encoding="utf-8").startswith("---"):
            docs.append(Doc(p))
    return docs


# --------------------------------------------------------------------------- sổ phiên bản

def load_manifest():
    if MANIFEST.exists():
        return json.loads(MANIFEST.read_text(encoding="utf-8"))
    return {}


def save_manifest(data):
    MANIFEST.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def check_version(doc: Doc, manifest) -> str:
    """Trả về 'new' (phiên bản mới), 'same' (đã phát hành, không đổi). Ném lỗi nếu vi phạm."""
    if doc.version not in doc.history_versions():
        raise DocError(f"{doc.path.name}: bảng '{HISTORY_HEADING}' chưa có dòng cho phiên bản {doc.version}")
    released = manifest.get(doc.doc_id, {})
    if doc.version in released:
        if released[doc.version]["sha256"] != doc.fingerprint:
            raise DocError(
                f"{doc.path.name}: nội dung đã thay đổi nhưng phiên bản vẫn là {doc.version} (đã phát hành ngày "
                f"{released[doc.version]['released']}).\n"
                f"  -> Tăng phiên bản: python tools/docs-pdf/md2pdf.py bump {rel(doc.path)} --note \"...\"\n"
                f"  -> Hoặc xem thử:   python tools/docs-pdf/md2pdf.py build {rel(doc.path)} --draft")
        return "same"
    newer = [v for v in released if vkey(v) >= vkey(doc.version)]
    if newer:
        raise DocError(f"{doc.path.name}: phiên bản {doc.version} không lớn hơn bản đã phát hành {max(newer, key=vkey)}")
    return "new"


def rel(p: Path):
    try:
        return p.relative_to(ROOT).as_posix()
    except ValueError:
        return str(p)


# --------------------------------------------------------------------------- Markdown -> HTML

def split_row(line: str):
    line = line.strip()
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|"):
        line = line[:-1]
    cells, buf, code = [], "", False
    for i, ch in enumerate(line):
        if ch == "`":
            code = not code
        if ch == "|" and not code and (i == 0 or line[i - 1] != "\\"):
            cells.append(buf.strip()); buf = ""
        else:
            buf += ch
    cells.append(buf.strip())
    return [c.replace("\\|", "|") for c in cells]


def inline(text: str) -> str:
    codes = []

    def keep_code(m):
        codes.append("<code>" + html.escape(m.group(1)) + "</code>")
        return f"\x00{len(codes) - 1}\x00"

    text = re.sub(r"`([^`]+)`", keep_code, text)
    text = html.escape(text, quote=False)
    text = re.sub(r"\[([^\]]+)\]\(([^)\s]+)\)", lambda m: f'<a href="{html.escape(m.group(2))}">{m.group(1)}</a>', text)
    text = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", text)
    text = re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<em>\1</em>", text)
    text = re.sub(r"(?<!\w)_(?!\s)(.+?)(?<!\s)_(?!\w)", r"<em>\1</em>", text)
    text = text.replace("  \n", "<br>")
    return re.sub(r"\x00(\d+)\x00", lambda m: codes[int(m.group(1))], text)


def slugify(text: str, used: set) -> str:
    base = re.sub(r"[^\w]+", "-", text.lower()).strip("-") or "muc"
    s, n = base, 2
    while s in used:
        s, n = f"{base}-{n}", n + 1
    used.add(s)
    return s


LIST_RE = re.compile(r"^(\s*)([-*+]|\d+[.)])\s+(.*)$")


def render_list(lines, i):
    """Danh sách (có lồng nhau theo thụt lề). Trả về (html, chỉ số dòng kế tiếp)."""
    indent = len(LIST_RE.match(lines[i]).group(1))
    ordered = LIST_RE.match(lines[i]).group(2)[0].isdigit()
    tag = "ol" if ordered else "ul"
    out = [f"<{tag}>"]
    while i < len(lines):
        m = LIST_RE.match(lines[i])
        if m and len(m.group(1)) == indent:
            item = [m.group(3)]
            i += 1
            sub = ""
            while i < len(lines) and lines[i].strip():
                m2 = LIST_RE.match(lines[i])
                if m2 and len(m2.group(1)) > indent:
                    h, i = render_list(lines, i)
                    sub += h
                elif m2:
                    break
                else:
                    item.append(lines[i].strip()); i += 1
            out.append("<li>" + inline("\n".join(item)) + sub + "</li>")
            # một dòng trống giữa các mục cùng cấp vẫn là cùng danh sách
            if i < len(lines) and not lines[i].strip() and i + 1 < len(lines):
                m3 = LIST_RE.match(lines[i + 1])
                if m3 and len(m3.group(1)) == indent and m3.group(2)[0].isdigit() == ordered:
                    i += 1
        elif m and len(m.group(1)) > indent:
            h, i = render_list(lines, i)
            out[-1] = out[-1][:-5] + h + "</li>"
        else:
            break
    out.append(f"</{tag}>")
    return "".join(out), i


# --------------------------------------------------------------------------- sơ đồ luồng (khối ```flow)
#
#   # Sơ đồ 1 – Tiêu đề                 tiêu đề sơ đồ (không bắt buộc)
#   (Điểm bắt đầu / kết thúc)          ô bo tròn
#   [Trọng tài] Việc cần làm           một bước, tô màu theo người làm
#   Việc không ghi người làm           một bước không tô màu
#   ? Câu hỏi rẽ nhánh                 ô quyết định; các dòng thụt lề ngay sau là các nhánh:
#     Nhãn: [Đội] Bước -> [App] Bước   một nhánh, các bước nối bằng ->, nhập lại vào luồng chính
#     Nhãn: [Đội] Bước -> (Kết thúc)   nhánh dừng ở ô bo tròn thì không nhập lại
#     Nhãn: ↺ Quay lại bước X          nhánh quay vòng, không nhập lại
#   @ Trọng tài: làm gì trong luồng     bảng "Thành phần tham gia" dưới sơ đồ (mỗi dòng một thành phần)

ACTOR_COLORS = {
    "trọng tài": ("#1f5f99", "#e4eef8"),
    "trưởng trọng tài": ("#3f3d99", "#e8e7f7"),
    "admin": ("#6d4c41", "#f3ebe7"),
    "đội": ("#2e7d32", "#e6f4e7"),
    "đội còn lại": ("#00796b", "#dff2ef"),
    "obs": ("#8e3b9e", "#f4e8f7"),
    "hệ thống": ("#546e7a", "#eceff1"),
    "app": ("#b45309", "#fdf0e1"),
    "máy chủ amos": ("#37474f", "#e3e7ea"),
    "máy chủ cloud": ("#0277bd", "#e1f2fb"),
}
DEFAULT_ACTOR = ("#78909c", "#ffffff")


def flow_item(text: str):
    text = text.strip()
    if text.startswith("(") and text.endswith(")"):
        return ("term", None, text[1:-1].strip())
    if text.startswith("↺"):
        return ("loop", None, text[1:].strip())
    m = re.match(r"^\[([^\]]+)\]\s*(.*)$", text)
    if m:
        return ("step", m.group(1).strip(), m.group(2))
    return ("step", None, text)


def parse_flow(lines):
    title, items, roles = "", [], []
    for raw in lines:
        if not raw.strip():
            continue
        s = raw.strip()
        indented = raw[:1] in (" ", "\t")
        if s.startswith("# ") and not items:
            title = s[2:].strip()
        elif s.startswith("@"):
            m = re.match(r"^@\s*([^:]+):\s*(.+)$", s)
            if not m:
                raise DocError(f"Sơ đồ '{title}': dòng thành phần phải dạng '@ Tên: làm gì', gặp '{s}'")
            roles.append((m.group(1).strip(), m.group(2).strip()))
        elif indented and items and items[-1][0] == "dec":
            m = re.match(r"^([^:\[\]]{1,40}):\s*(.+)$", s)
            if not m:
                raise DocError(f"Sơ đồ '{title}': nhánh phải dạng 'Nhãn: bước -> bước', gặp '{s}'")
            steps = [flow_item(x) for x in m.group(2).split("->")]
            merges = steps[-1][0] == "step"
            items[-1][3].append((m.group(1).strip(), steps, merges))
        elif s.startswith("?"):
            items.append(("dec", None, s[1:].strip(), []))
        else:
            items.append(flow_item(s))
    for it in items:
        if it[0] == "dec" and not it[3]:
            raise DocError(f"Sơ đồ '{title}': ô quyết định '{it[2]}' chưa có nhánh nào")
    return title, items, roles


def actor_style(actor):
    c, bg = ACTOR_COLORS.get(actor.lower(), DEFAULT_ACTOR)
    return f"--c:{c};--bg:{bg}"


def flow_node(kind, actor, text, used):
    if kind == "term":
        return f'<div class="fl-term">{inline(text)}</div>'
    if kind == "loop":
        return f'<div class="fl-loop">↺ {inline(text)}</div>'
    if actor is None:
        return f'<div class="fl-node">{inline(text)}</div>'
    c, bg = ACTOR_COLORS.get(actor.lower(), DEFAULT_ACTOR)
    if actor not in used:
        used.append(actor)
    return (f'<div class="fl-node" style="--c:{c};--bg:{bg}"><span class="fl-actor">{html.escape(actor)}</span>'
            f'{inline(text)}</div>')


def render_flow(lines) -> str:
    title, items, roles = parse_flow(lines)
    used, col = [], []
    prev = None
    for it in items:
        if prev is not None and not (prev[0] == "dec" and not any(b[2] for b in prev[3])):
            col.append('<div class="fl-arrow"></div>')
        if it[0] != "dec":
            col.append(flow_node(*it, used))
        else:
            branches = it[3]
            n = len(branches)
            centers = [(k + 0.5) * 100 / n for k in range(n)]
            col.append(f'<div class="fl-dec">{inline(it[2])}</div><div class="fl-line"></div>')

            def span(cs):
                lo, hi = min(cs + [50.0]), max(cs + [50.0])
                return f"left:{lo:.2f}%;right:{100 - hi:.2f}%"

            parts = [f'<div class="fl-branches"><div class="fl-split" style="{span(centers)}"></div>']
            merging = [centers[k] for k, b in enumerate(branches) if b[2]]
            if merging:
                parts.append(f'<div class="fl-join" style="{span(merging)}"></div>')
            for label, steps, merges in branches:
                parts.append('<div class="fl-br"><div class="fl-line"></div>'
                             f'<div class="fl-blabel">{inline(label)}</div>')
                for k, st in enumerate(steps):
                    parts.append('<div class="fl-arrow"></div>' + flow_node(*st, used))
                parts.append('<div class="fl-tail"></div>' if merges else "")
                parts.append("</div>")
            parts.append("</div>")
            col.append("".join(parts))
        prev = it
    head = f'<figcaption>{inline(title)}</figcaption>' if title else ""
    if roles:
        # bảng thành phần thay cho chú thích màu
        foot = ('<table class="fl-roles"><thead><tr><th>Thành phần tham gia</th><th>Làm gì trong luồng này</th>'
                '</tr></thead><tbody>' + "".join(
                    f'<tr><td><span class="fl-chip" style="{actor_style(a)}">{html.escape(a)}</span></td>'
                    f"<td>{inline(d)}</td></tr>" for a, d in roles) + "</tbody></table>")
    else:
        legend = "".join(f'<span style="{actor_style(a)}">{html.escape(a)}</span>' for a in used)
        head += f'<div class="fl-legend">{legend}</div>' if legend else ""
        foot = ""
    # bảng nằm ngoài khung sơ đồ để được phép sang trang, còn sơ đồ thì luôn liền một khối
    return f'<figure class="flow">{head}<div class="fl-col">{"".join(col)}</div></figure>{foot}'


def md_to_html(md: str):
    """Trả về (html, mục lục [(cấp, id, tiêu đề)])."""
    lines = md.split("\n")
    out, toc, used = [], [], set()
    last_heading = ""
    i = 0
    while i < len(lines):
        line = lines[i]
        s = line.strip()
        if not s:
            i += 1; continue
        if s.startswith("```"):
            j = i + 1
            while j < len(lines) and not lines[j].strip().startswith("```"):
                j += 1
            if s[3:].strip().lower() == "flow":
                out.append(render_flow(lines[i + 1:j]))
            else:
                out.append("<pre><code>" + html.escape("\n".join(lines[i + 1:j])) + "</code></pre>")
            i = j + 1; continue
        m = re.match(r"^(#{1,6})\s+(.*?)\s*#*$", s)
        if m:
            level, title = len(m.group(1)), m.group(2)
            last_heading = title
            hid = slugify(title, used)
            if level <= 2:
                toc.append((level, hid, title))
            cls = ' class="history"' if title == HISTORY_HEADING else ""
            out.append(f'<h{level} id="{hid}"{cls}>{inline(title)}</h{level}>')
            i += 1; continue
        if re.fullmatch(r"(-{3,}|\*{3,}|_{3,})", s):
            out.append("<hr>"); i += 1; continue
        if s.startswith("|") and i + 1 < len(lines) and re.fullmatch(r"\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?", lines[i + 1].strip()):
            head = split_row(s)
            aligns = []
            for c in split_row(lines[i + 1]):
                aligns.append("center" if c.startswith(":") and c.endswith(":") else "right" if c.endswith(":") else "")
            i += 2
            rows = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                rows.append(split_row(lines[i])); i += 1
            cols = len(head)
            kind = " history" if last_heading == HISTORY_HEADING else ""
            t = [f'<table class="cols-{cols}{kind}"><thead><tr>']
            al = [f' style="text-align:{aligns[k]}"' if k < len(aligns) and aligns[k] else "" for k in range(cols)]
            for k, c in enumerate(head):
                t.append(f"<th{al[k]}>{inline(c)}</th>")
            t.append("</tr></thead><tbody>")
            for r in rows:
                r = (r + [""] * cols)[:cols]
                t.append("<tr>" + "".join(f"<td{al[k]}>{inline(c)}</td>" for k, c in enumerate(r)) + "</tr>")
            t.append("</tbody></table>")
            out.append("".join(t)); continue
        if s.startswith(">"):
            buf = []
            while i < len(lines) and lines[i].strip().startswith(">"):
                buf.append(lines[i].strip()[1:].lstrip()); i += 1
            inner, _ = md_to_html("\n".join(buf))
            out.append("<blockquote>" + inner + "</blockquote>"); continue
        if LIST_RE.match(line):
            h, i = render_list(lines, i)
            out.append(h); continue
        buf = []
        while i < len(lines) and lines[i].strip() and not (
                lines[i].strip().startswith(("#", "|", ">", "```")) or LIST_RE.match(lines[i])):
            buf.append(lines[i] if lines[i].endswith("  ") else lines[i].strip()); i += 1
        out.append("<p>" + inline("\n".join(buf)) + "</p>")
    return "\n".join(out), toc


# --------------------------------------------------------------------------- HTML -> PDF

def build_html(doc: Doc, draft: bool) -> str:
    body, toc = md_to_html(doc.body)
    footer_left = f"{doc.doc_id} · Phiên bản {doc.version}{' (NHÁP)' if draft else ''} · {doc.date_vn}"
    css = STYLE.read_text(encoding="utf-8").replace("__FOOTER_LEFT__", footer_left.replace('"', "'"))
    toc_html = "".join(
        f'<li class="lv{lv}"><a href="#{hid}">{inline(t)}</a></li>' for lv, hid, t in toc)
    meta_rows = [("Mã tài liệu", doc.doc_id), ("Phiên bản", doc.version + (" – BẢN NHÁP" if draft else "")),
                 ("Ngày", doc.date_vn)]
    if doc.meta.get("audience"):
        meta_rows.append(("Dành cho", doc.meta["audience"]))
    if doc.meta.get("author"):
        meta_rows.append(("Người soạn", doc.meta["author"]))
    cover = (
        '<section class="cover">'
        '<div class="brand">AMOS</div>'
        f'<h1 class="title">{inline(doc.meta["title"])}</h1>'
        + (f'<div class="subtitle">{inline(doc.meta["subtitle"])}</div>' if doc.meta.get("subtitle") else "")
        + '<table class="meta">' + "".join(f"<tr><th>{k}</th><td>{html.escape(v)}</td></tr>" for k, v in meta_rows)
        + "</table></section>"
        + '<section class="toc"><div class="toc-title">Nội dung</div><ol>' + toc_html + "</ol></section>")
    watermark = '<div class="watermark">BẢN NHÁP</div>' if draft else ""
    return (f'<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8">'
            f"<title>{html.escape(doc.meta['title'])} – v{doc.version}</title>"
            f"<style>{css}</style></head><body>{watermark}{cover}<main>{body}</main></body></html>")


def find_browser():
    for b in BROWSERS:
        if b and Path(b).exists():
            return b
    for name in ("chrome", "msedge", "google-chrome", "chromium"):
        p = shutil.which(name)
        if p:
            return p
    raise DocError("Không tìm thấy Chrome hoặc Edge. Đặt biến môi trường AMOS_PDF_BROWSER trỏ tới chrome.exe/msedge.exe")


def html_to_pdf(html_text: str, pdf: Path):
    browser = find_browser()
    with tempfile.TemporaryDirectory(prefix="amos-md2pdf-") as tmp:
        src = Path(tmp) / "doc.html"
        src.write_text(html_text, encoding="utf-8")
        pdf.parent.mkdir(parents=True, exist_ok=True)
        if pdf.exists():
            pdf.unlink()
        cmd = [browser, "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
               f"--user-data-dir={Path(tmp) / 'profile'}", "--no-pdf-header-footer",
               "--generate-pdf-document-outline", f"--print-to-pdf={pdf}", src.as_uri()]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if not pdf.exists() or pdf.stat().st_size == 0:
            raise DocError(f"Trình duyệt không tạo được PDF ({r.returncode}): {r.stderr[-800:]}")
    return pdf


# --------------------------------------------------------------------------- lệnh

def cmd_build(args):
    manifest = load_manifest()
    ok = True
    for doc in find_docs(args.files):
        try:
            state = None if args.draft else check_version(doc, manifest)
            pdf = OUT / doc.pdf_name(args.draft)
            OUT.mkdir(parents=True, exist_ok=True)
            if args.html:
                pdf.with_suffix(".html").write_text(build_html(doc, args.draft), encoding="utf-8")
            html_to_pdf(build_html(doc, args.draft), pdf)
            if state == "new":
                manifest.setdefault(doc.doc_id, {})[doc.version] = {
                    "date": doc.meta["date"], "released": dt.date.today().isoformat(),
                    "sha256": doc.fingerprint, "source": rel(doc.path), "pdf": rel(pdf)}
                save_manifest(manifest)
            tag = "bản nháp" if args.draft else ("phát hành mới" if state == "new" else "xuất lại, nội dung không đổi")
            print(f"[OK] {doc.doc_id} v{doc.version} ({tag}) -> {rel(pdf)}")
        except DocError as e:
            ok = False
            print(f"[LỖI] {e}", file=sys.stderr)
    return 0 if ok else 1


def cmd_check(args):
    manifest = load_manifest()
    ok = True
    for doc in find_docs(args.files):
        try:
            state = check_version(doc, manifest)
            print(f"[OK] {doc.doc_id} v{doc.version}: {'chưa phát hành' if state == 'new' else 'khớp bản đã phát hành'}")
        except DocError as e:
            ok = False
            print(f"[LỖI] {e}", file=sys.stderr)
    return 0 if ok else 1


def cmd_bump(args):
    doc = Doc(Path(args.file).resolve())
    major, minor = vkey(doc.version)
    new = f"{major + 1}.0" if args.major else f"{major}.{minor + 1}"
    today = dt.date.today()
    text = doc.text
    text = re.sub(r"(?m)^version:.*$", f"version: {new}", text, count=1)
    text = re.sub(r"(?m)^date:.*$", f"date: {today.isoformat()}", text, count=1)
    idx = text.find("# " + HISTORY_HEADING)
    if idx < 0:
        raise DocError(f"{doc.path.name}: không thấy mục '# {HISTORY_HEADING}'")
    lines = text[idx:].split("\n")
    last = max(k for k, l in enumerate(lines) if l.startswith("|"))
    note = args.note.replace("|", "\\|").replace("\n", " ")
    lines.insert(last + 1, f"| {new} | {today.strftime('%d/%m/%Y')} | {note} |")
    text = text[:idx] + "\n".join(lines)
    doc.path.write_text(text, encoding="utf-8", newline="\n")
    print(f"[OK] {doc.doc_id}: {doc.version} -> {new}. Kiểm tra lại nội dung rồi chạy build.")
    return 0


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
        sys.stderr.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description="Markdown -> PDF cho docs/overview, có quản lý phiên bản")
    sub = p.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build", help="xuất PDF")
    b.add_argument("files", nargs="*")
    b.add_argument("--draft", action="store_true", help="bản nháp, không ghi sổ phiên bản")
    b.add_argument("--html", action="store_true", help="giữ thêm tệp HTML cạnh PDF (để soát giao diện)")
    c = sub.add_parser("check", help="chỉ kiểm tra phiên bản")
    c.add_argument("files", nargs="*")
    u = sub.add_parser("bump", help="tăng phiên bản")
    u.add_argument("file")
    u.add_argument("--note", required=True, help="nội dung thay đổi, ghi vào bảng lịch sử")
    u.add_argument("--major", action="store_true")
    a = p.parse_args()
    try:
        return {"build": cmd_build, "check": cmd_check, "bump": cmd_bump}[a.cmd](a)
    except DocError as e:
        print(f"[LỖI] {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
