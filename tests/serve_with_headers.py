#!/usr/bin/env python3
"""Serve the site locally with the production `_headers` rules applied.

Cloudflare Pages only applies `_headers` in production, so a CSP that breaks the
site would otherwise not be discovered until after deployment. This reproduces the
matching locally, which lets CI and a developer catch a CSP regression before it
ships.

    python tests/serve_with_headers.py [port]

Matching follows the Pages rules that matter here: a rule path may end in `*` as a
prefix wildcard, every matching rule contributes its headers, and a later rule
overrides an earlier one for the same header name (so `/admin/*` can tighten `/*`).
"""
from __future__ import annotations

import http.server
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HEADERS_FILE = ROOT / "_headers"


def parse_headers(path: Path) -> list[tuple[str, list[tuple[str, str]]]]:
    """Return [(rule_path, [(header, value), ...]), ...] in file order."""
    rules: list[tuple[str, list[tuple[str, str]]]] = []
    current: str | None = None
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.rstrip()
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line.startswith((" ", "\t")):
            current = line.strip()
            rules.append((current, []))
        elif rules:
            name, _, value = line.strip().partition(":")
            if value:
                rules[-1][1].append((name.strip(), value.strip()))
    return rules


def matches(rule: str, url_path: str) -> bool:
    if rule.endswith("*"):
        return url_path.startswith(rule[:-1])
    return url_path == rule


class Handler(http.server.SimpleHTTPRequestHandler):
    rules: list[tuple[str, list[tuple[str, str]]]] = []

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        applied: dict[str, str] = {}
        url_path = self.path.split("?")[0]
        for rule, headers in self.rules:
            if matches(rule, url_path):
                for name, value in headers:
                    applied[name] = value  # later match wins
        for name, value in applied.items():
            self.send_header(name, value)
        super().end_headers()

    def log_message(self, *args):  # keep the test output readable
        pass


def main() -> int:
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    if not HEADERS_FILE.exists():
        print(f"FAIL: {HEADERS_FILE} not found", file=sys.stderr)
        return 1
    Handler.rules = parse_headers(HEADERS_FILE)
    print(f"serving {ROOT} on http://127.0.0.1:{port} with {len(Handler.rules)} _headers rules")
    http.server.ThreadingHTTPServer(("127.0.0.1", port), Handler).serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
