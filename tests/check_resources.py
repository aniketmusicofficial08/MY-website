#!/usr/bin/env python3
"""Resource-integrity gate: every local reference must resolve, case-exactly.

Windows and macOS resolve paths case-insensitively; Cloudflare's edge and Linux CI
do not. A reference to `Assets/Hero.WEBP` therefore works on the developer's machine
and 404s in production. This gate catches that class of bug before deploy, alongside
plain missing files, duplicate element ids and broken SVG sprite references.

    python tests/check_resources.py

Exit code 0 = pass, 1 = at least one broken or case-mismatched reference.
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
import urllib.parse
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIP_DIRS = {".git", "node_modules", "tests"}


def walk(suffix: str) -> list[Path]:
    found = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for fn in filenames:
            if fn.endswith(suffix):
                found.append(Path(dirpath) / fn)
    return sorted(found)


def disk_index() -> tuple[set[str], dict[str, str]]:
    exact: set[str] = set()
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in {".git", "node_modules"}]
        for fn in filenames:
            rel = os.path.relpath(os.path.join(dirpath, fn), ROOT).replace("\\", "/")
            exact.add(rel)
    return exact, {p.lower(): p for p in exact}


EXACT, LOWER = disk_index()
failures: list[str] = []
checked = 0

# Absolute site paths (/, /feedback.html) are canonical URLs resolved by the host,
# not files on disk, so they are out of scope here.
EXTERNAL = re.compile(r"^(https?:|mailto:|tel:|data:|javascript:|//|/|#)", re.I)


def check(base: Path, ref: str, where: str) -> None:
    global checked
    ref = ref.split("#")[0].split("?")[0].strip()
    if not ref or EXTERNAL.match(ref):
        return
    checked += 1
    target = os.path.normpath(os.path.join(base.parent, urllib.parse.unquote(ref)))
    rel = os.path.relpath(target, ROOT).replace("\\", "/")
    if rel in EXACT:
        return
    if rel.lower() in LOWER:
        failures.append(f"CASE MISMATCH  {where}  '{ref}' -> disk has '{LOWER[rel.lower()]}'")
    else:
        failures.append(f"MISSING        {where}  '{ref}'")


ATTR = re.compile(r'\b(?:href|src|poster|action|data-full|data-video|data-poster)="([^"]+)"')
SRCSET = re.compile(r'\bsrcset="([^"]+)"', re.S)
CSS_URL = re.compile(r'url\(\s*["\']?([^"\')]+)["\']?\s*\)')
JS_ASSET = re.compile(r'["\'](assets/[^"\'\s]+)["\']')

for html in walk(".html"):
    text = html.read_text(encoding="utf-8", errors="replace")
    rel_name = html.relative_to(ROOT).as_posix()

    ids = re.findall(r'\bid="([^"]+)"', text)
    for dup, n in Counter(ids).items():
        if n > 1:
            failures.append(f"DUPLICATE ID   {rel_name}  '{dup}' x{n}")

    symbols = set(re.findall(r'<symbol\s+id="([^"]+)"', text))
    used = set(re.findall(r'<use\s+href="#([^"]+)"', text))
    for missing in sorted(used - symbols):
        failures.append(f"BROKEN SPRITE  {rel_name}  <use href=\"#{missing}\"> has no <symbol>")

    for m in SRCSET.finditer(text):
        for part in m.group(1).split(","):
            candidate = part.strip().split()[0] if part.strip() else ""
            if candidate:
                check(html, candidate, f"{rel_name} (srcset)")
    without_srcset = SRCSET.sub("", text)
    for m in ATTR.finditer(without_srcset):
        check(html, m.group(1), rel_name)

DATA_URI_DQ = re.compile(r'url\(\s*"data:.*?"\s*\)', re.S)
DATA_URI_SQ = re.compile(r"url\(\s*'data:.*?'\s*\)", re.S)
DATA_URI_BARE = re.compile(r"url\(\s*data:[^)]*\)")

for css in walk(".css"):
    text = css.read_text(encoding="utf-8", errors="replace")
    # Inline data: URIs contain their own url(...) and #fragments - e.g. the SVG grain
    # texture references filter="url(%23n)". Strip them before scanning so their
    # internals are not mistaken for file references.
    text = DATA_URI_DQ.sub("url()", text)
    text = DATA_URI_SQ.sub("url()", text)
    text = DATA_URI_BARE.sub("url()", text)
    for m in CSS_URL.finditer(text):
        check(css, m.group(1), css.relative_to(ROOT).as_posix())

# Asset strings inside client JS resolve against the PAGE that loads the script,
# and every page here sits at the repository root.
for js in walk(".js"):
    if js.relative_to(ROOT).as_posix().startswith("supabase/"):
        continue
    text = js.read_text(encoding="utf-8", errors="replace")
    for m in JS_ASSET.finditer(text):
        check(ROOT / "index.html", m.group(1), js.relative_to(ROOT).as_posix())

print(f"resource integrity: {checked - len(failures)}/{checked} references resolve")
if failures:
    print(f"\n  {len(failures)} FAILURE(S):")
    for f in failures:
        print(f"    {f}")
    sys.exit(1)
print("  PASS - no missing files, no case mismatches, no duplicate ids, no broken sprites")
