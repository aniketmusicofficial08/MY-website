#!/usr/bin/env python3
"""Repository policy gate: secrets, forbidden paths, and deployment file limits.

Runs against files Git actually tracks, so it reflects what would be deployed
rather than whatever happens to be sitting in the working directory.

    python tests/check_repo_policy.py

Exit code 0 = pass, 1 = policy violation. Secret VALUES are never printed - only
file, line and the kind of credential - so CI logs never become a leak themselves.
"""
from __future__ import annotations

import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Cloudflare Pages refuses any single file over 25 MiB.
HARD_MAX_BYTES = 25 * 1024 * 1024
WARN_BYTES = 20 * 1024 * 1024

FORBIDDEN_PATHS = [
    (".mcp.json", "MCP server config carries an auth header template"),
    (".codex/", "local agent workspace"),
    ("assets/media/originals/", "raw camera masters - not deployment assets"),
]

# Raw originals committed before the .gitignore rule existed. They are reported as
# debt on every run but do not fail the build, because removing them rewrites shared
# history and that has to be a deliberate, separately-approved decision. Anything NOT
# on this list that lands under assets/media/originals/ is a hard failure.
GRANDFATHERED_ORIGINALS_PREFIXES = (
    "assets/media/originals/photos/",
    "assets/media/originals/videos/",
)

FORBIDDEN_SUFFIXES = [".env", ".pem", ".key", ".pfx", ".p12"]

# Patterns are deliberately shaped around credentials this project could plausibly
# leak. Each entry: (label, regex). Matches report location only.
SECRET_PATTERNS = [
    ("Supabase service-role / legacy JWT", re.compile(r"eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}")),
    ("Supabase secret key", re.compile(r"\bsb_secret_[A-Za-z0-9_-]{8,}")),
    ("Supabase access token", re.compile(r"\bsbp_[0-9a-f]{40,}")),
    ("Resend API key", re.compile(r"\bre_[A-Za-z0-9_-]{16,}")),
    ("Cloudflare API token", re.compile(r"\bCF_API_TOKEN\s*[:=]\s*['\"][A-Za-z0-9_-]{20,}")),
    ("AWS access key id", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("Private key block", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----")),
    ("GitHub token", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}")),
    ("Slack token", re.compile(r"\bxox[abpsr]-[A-Za-z0-9-]{10,}")),
    ("Generic assigned secret", re.compile(r"(?i)\b(service_role_key|database_password|smtp_password|turnstile_secret)\s*[:=]\s*['\"][^'\"]{8,}")),
]

# The publishable/anon key is designed to ship in browser code; RLS gives it nothing.
ALLOWED_SECRET_LIKE = re.compile(r"sb_publishable_[A-Za-z0-9_-]+")

TEXT_SUFFIXES = {".html", ".js", ".mjs", ".ts", ".css", ".json", ".sql", ".md",
                 ".yml", ".yaml", ".txt", ".py", ".toml", ".sh"}


def tracked_files() -> list[str]:
    out = subprocess.run(["git", "ls-files", "--cached", "--others", "--exclude-standard", "-z"], cwd=ROOT, capture_output=True, text=True, check=True)
    return [p for p in out.stdout.split("\0") if p]


def main() -> int:
    failures: list[str] = []
    warnings: list[str] = []
    files = tracked_files()

    for rel in files:
        path = ROOT / rel

        for bad, why in FORBIDDEN_PATHS:
            if rel.startswith(bad) or rel == bad.rstrip("/"):
                if rel.startswith(GRANDFATHERED_ORIGINALS_PREFIXES):
                    warnings.append(f"pre-existing raw original still tracked  {rel}")
                else:
                    failures.append(f"FORBIDDEN PATH  {rel}  ({why})")

        if any(rel.endswith(s) for s in FORBIDDEN_SUFFIXES):
            failures.append(f"FORBIDDEN FILE TYPE  {rel}")

        if not path.exists():
            continue

        size = path.stat().st_size
        if size > HARD_MAX_BYTES:
            failures.append(f"FILE TOO LARGE  {rel}  {size / 1048576:.2f} MB  (Cloudflare Pages limit 25 MB)")
        elif size > WARN_BYTES:
            warnings.append(f"large file  {rel}  {size / 1048576:.2f} MB  (under the 25 MB limit, watch it)")

        if path.suffix.lower() not in TEXT_SUFFIXES:
            continue
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        for lineno, line in enumerate(text.splitlines(), 1):
            scrubbed = ALLOWED_SECRET_LIKE.sub("", line)
            for label, pattern in SECRET_PATTERNS:
                if pattern.search(scrubbed):
                    failures.append(f"POSSIBLE SECRET  {rel}:{lineno}  [{label}]")

    print(f"repo policy: scanned {len(files)} tracked files")
    for w in warnings:
        print(f"  WARN  {w}")
    if failures:
        print(f"\n  {len(failures)} POLICY FAILURE(S):")
        for f in failures:
            print(f"    {f}")
        return 1
    print("  PASS - no secrets, no forbidden paths, no oversized deployment files")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
