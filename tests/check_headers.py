#!/usr/bin/env python3
"""Assert the production `_headers` policy exists and has not been weakened.

A CSP is easy to relax under deadline pressure ("just add 'unsafe-inline' to make it
work") and the weakening is invisible in review. This gate makes that a build failure.

    python tests/check_headers.py

Exit code 0 = pass, 1 = a required header is missing or a forbidden directive appeared.
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
HEADERS = ROOT / "_headers"

REQUIRED_ON_ALL = [
    "Content-Security-Policy",
    "X-Content-Type-Options",
    "X-Frame-Options",
    "Referrer-Policy",
    "Permissions-Policy",
]

# Directives that must appear in every Content-Security-Policy in the file.
REQUIRED_CSP_DIRECTIVES = [
    "default-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
    "form-action 'self'",
]

# Directives that must never appear. 'unsafe-inline' in style-src is included because
# the codebase has zero inline styles - if one is reintroduced the fix is to add a
# class, not to relax the policy.
FORBIDDEN_CSP = ["'unsafe-eval'", "'unsafe-inline'", "script-src *", "default-src *"]


def main() -> int:
    if not HEADERS.exists():
        print("FAIL: _headers is missing - the site would deploy with no security headers")
        return 1

    text = HEADERS.read_text(encoding="utf-8")
    lines = [l for l in text.splitlines() if l.strip() and not l.lstrip().startswith("#")]
    failures: list[str] = []

    # The catch-all rule must carry every required header.
    try:
        star = lines.index("/*")
    except ValueError:
        failures.append("no '/*' catch-all rule - headers would not apply site-wide")
        star = None

    if star is not None:
        block = []
        for line in lines[star + 1:]:
            if not line.startswith((" ", "\t")):
                break
            block.append(line.strip())
        joined = "\n".join(block)
        for header in REQUIRED_ON_ALL:
            if not re.search(rf"^{re.escape(header)}\s*:", joined, re.M):
                failures.append(f"'/*' is missing required header: {header}")

    csps = re.findall(r"^\s*Content-Security-Policy\s*:\s*(.+)$", text, re.M)
    if not csps:
        failures.append("no Content-Security-Policy defined anywhere")

    for csp in csps:
        for directive in REQUIRED_CSP_DIRECTIVES:
            if directive not in csp:
                failures.append(f"CSP missing required directive: {directive}")
        for bad in FORBIDDEN_CSP:
            if bad in csp:
                failures.append(f"CSP contains forbidden directive: {bad}")

    print(f"security headers: {len(csps)} CSP policy/policies checked")
    if failures:
        print(f"\n  {len(failures)} FAILURE(S):")
        for f in failures:
            print(f"    {f}")
        return 1
    print("  PASS - required headers present, no unsafe-inline/unsafe-eval, no wildcard sources")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
