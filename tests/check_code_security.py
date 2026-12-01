#!/usr/bin/env python3
"""Static code-security gate.

Blocks the dangerous-sink patterns outright, and reports known accepted debt as
warnings so the gate stays green and honest rather than being silenced.

    python tests/check_code_security.py

Exit code 0 = pass, 1 = a blocking pattern was found.
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKIP = {".git", "node_modules", "tests"}

# Sinks that have no safe use anywhere in this codebase.
BLOCKING = [
    ("eval()", re.compile(r"\beval\s*\(")),
    ("new Function()", re.compile(r"\bnew\s+Function\s*\(")),
    ("document.write", re.compile(r"\bdocument\.write(?:ln)?\s*\(")),
    ("outerHTML assignment", re.compile(r"\.outerHTML\s*=")),
    ("insertAdjacentHTML", re.compile(r"\.insertAdjacentHTML\s*\(")),
    ("javascript: URL", re.compile(r"""["']javascript:""")),
    ("secret in browser storage", re.compile(r"(?:localStorage|sessionStorage)\.setItem\(\s*['\"][^'\"]*(?:secret|token|password|service_role)")),
]

# innerHTML is used deliberately for admin list rendering. Every interpolation of
# user data there goes through esc(); this check flags any innerHTML assignment whose
# template interpolates something that is NOT wrapped in esc()/escapeHtml().
INNER_HTML = re.compile(r"\.innerHTML\s*=")
UNESCAPED_INTERP = re.compile(r"\$\{(?!\s*(?:esc|escapeHtml)\s*\()([^}]*)\}")

# Interpolations that are safe by construction: internally generated values, loop
# indices, and developer-authored HTML fragments built from already-escaped parts.
SAFE_INTERP = re.compile(
    r"^\s*(?:"
    r"[A-Za-z_$][\w$]*\s*\?\s*.*|"          # ternaries over internal flags
    r"(?:actionsHtml|detailGrid\(row\)|emailFlag\(row\)|statusRows|cells\.join\(\"\"\)|"
    r"contact|actions|retry|meta|caption|title|index|day|iso|cls|icon|label|"
    r"parts\.join\(\"\"\)|view\.map.*|rows\.map.*|recent\.map.*|EVENT_TYPES\.map.*|"
    r"feedbackVideos\.map.*|Array\.from.*)"
    r")\s*$"
)


def files(suffixes: tuple[str, ...]) -> list[Path]:
    out = []
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in SKIP]
        for fn in filenames:
            if fn.endswith(suffixes):
                out.append(Path(dirpath) / fn)
    return sorted(out)


def main() -> int:
    failures: list[str] = []
    warnings: list[str] = []

    for path in files((".js", ".mjs", ".ts", ".html")):
        rel = path.relative_to(ROOT).as_posix()
        text = path.read_text(encoding="utf-8", errors="replace")
        for lineno, line in enumerate(text.splitlines(), 1):
            stripped = line.strip()
            if stripped.startswith(("//", "*", "/*", "#")):
                continue
            for label, pattern in BLOCKING:
                if pattern.search(line):
                    failures.append(f"{rel}:{lineno}  {label}")
            if INNER_HTML.search(line):
                # look ahead over the template that follows the assignment
                window = "\n".join(text.splitlines()[lineno - 1: lineno + 14])
                for m in UNESCAPED_INTERP.finditer(window):
                    expr = m.group(1)
                    if not SAFE_INTERP.match(expr):
                        warnings.append(f"{rel}:{lineno}  innerHTML interpolates ${{{expr.strip()[:48]}}} - confirm it cannot carry user input")

    # Known accepted debt, surfaced every run so it is never forgotten.
    for path in files((".ts",)):
        rel = path.relative_to(ROOT).as_posix()
        if not rel.startswith("supabase/functions/"):
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        if '"Access-Control-Allow-Origin": "*"' in text and "/admin-" in f"/{rel}":
            warnings.append(f"{rel}  admin endpoint uses wildcard CORS - tighten to an origin allow-list (tracked as P2)")
        if 'requestContext(req, "POST"' in text:
            if "await readJson(req" not in text:
                failures.append(f"HTTP-JSON-{path.parent.name}: {rel} missing shared bounded JSON reader")
        elif "Deno.serve" in text and 'requestContext(req, "GET"' not in text:
            failures.append(f"HTTP-METHOD-{path.parent.name}: {rel} missing reviewed method guard")
        if path.parent.name.startswith("admin-") and 'requestContext(req, "POST", true)' not in text:
            failures.append(f"CORS-{path.parent.name}: {rel} missing privileged exact-origin policy")

    shared_http = (ROOT / "supabase/functions/_shared/http.ts").read_text(encoding="utf-8")
    for contract in ('req.headers.get("content-type")', 'req.body.getReader()', 'value.byteLength', 'reader.cancel()'):
        if contract not in shared_http:
            failures.append(f"HTTP-SHARED: missing bounded media-type guard component: {contract}")

    # ---------------------------------------------------------------- regressions
    # Public-page scripts render only through DOM APIs. The booking calendar used
    # to build its month grid by interpolating the availability endpoint's
    # `status` field into an HTML string; these two assertions keep that from
    # coming back. This is a static check, not a penetration test.
    booking = ROOT / "js" / "booking.js"
    if booking.exists():
        text = booking.read_text(encoding="utf-8", errors="replace")
        for lineno, line in enumerate(text.splitlines(), 1):
            if line.strip().startswith(("//", "*", "/*")):
                continue
            if ".innerHTML" in line:
                failures.append(
                    f"js/booking.js:{lineno}  calendar must render via DOM APIs, not innerHTML"
                )
        if "CAL_STATUSES" not in text:
            failures.append(
                "js/booking.js  availability `status` must be validated against a closed set"
            )

    for name in (
        "js/booking.js",
        "js/gallery.js",
        "js/main.js",
        "js/shell.js",
        "js/feedback.js",
        "js/challenge.js",
        "js/inquiry-chat.js",
    ):
        path = ROOT / name
        if not path.exists():
            continue
        for lineno, line in enumerate(path.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
            if line.strip().startswith(("//", "*", "/*")):
                continue
            if ".innerHTML" in line:
                failures.append(f"{name}:{lineno}  public script must not assign innerHTML")

    print("static code security:")
    for w in warnings:
        print(f"  WARN  {w}")
    if failures:
        print(f"\n  {len(failures)} BLOCKING FINDING(S):")
        for f in failures:
            print(f"    {f}")
        return 1
    print(f"  PASS - no eval/new Function/document.write/outerHTML/insertAdjacentHTML"
          f" sinks ({len(warnings)} warning(s) to review)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
