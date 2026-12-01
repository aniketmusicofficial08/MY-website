#!/usr/bin/env python3
"""Make a Supabase Edge Function executable under Node for testing.

Deno-specific edges are the only thing rewritten:
  - the `jsr:` import Node cannot resolve  -> a stub the test injects
  - `Deno.serve(handler)`                  -> `export const handler = (...)`
Everything else - all validation logic under test - is the genuine source, and the
script asserts that both substitutions actually applied so a change in the function's
shape fails loudly instead of silently testing nothing.

    python tests/build_handler.py <source.ts> <out.ts>
"""
from __future__ import annotations

import sys
import shutil
from pathlib import Path

PRELUDE = (
    "// AUTO-GENERATED TEST COPY - do not edit, do not commit build output.\n"
    "(globalThis as any).Deno = { env: { get: (k: string) => (globalThis as any).__ENV__?.[k] } };\n"
)

IMPORT_FROM = 'import { createClient } from "npm:@supabase/supabase-js@2.115.0";'
IMPORT_TO = (
    "const createClient = (_u: string, _k: string, _o?: unknown) => "
    "(globalThis as any).__STUB_CLIENT__;"
)
SERVE_FROM = "Deno.serve(async (req: Request) => {"
SERVE_TO = "export const handler = (async (req: Request) => {"


def main() -> int:
    if sys.argv[1:] == ["--all"]:
        for source in Path("supabase/functions").glob("*/index.ts"):
            sys.argv = [sys.argv[0], str(source), f"tests/.build/{source.parent.name}.handler.ts"]
            result = main()
            if result:
                return result
        return 0
    if len(sys.argv) != 3:
        print("usage: build_handler.py <source.ts> <out.ts>", file=sys.stderr)
        return 2

    src_path, out_path = Path(sys.argv[1]), Path(sys.argv[2])
    src = src_path.read_text(encoding="utf-8")

    if IMPORT_FROM not in src:
        print(f"FAIL: expected import line not found in {src_path}", file=sys.stderr)
        return 1
    if SERVE_FROM not in src:
        print(f"FAIL: expected Deno.serve signature not found in {src_path}", file=sys.stderr)
        return 1

    out = src.replace(IMPORT_FROM, IMPORT_TO).replace(SERVE_FROM, SERVE_TO)
    out = out.replace('"../_shared/', '"./_shared/')
    if "jsr:@supabase" in out or "Deno.serve" in out:
        print("FAIL: substitution left Deno-only syntax behind", file=sys.stderr)
        return 1

    out_path.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(src_path.parent.parent / "_shared", out_path.parent / "_shared", dirs_exist_ok=True)
    out_path.write_text(PRELUDE + out, encoding="utf-8")
    print(f"built {out_path.name} from {src_path} ({len(out.splitlines())} lines)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
