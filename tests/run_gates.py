"""Run every local source/handler gate; record exact command, exit code and output."""
from __future__ import annotations
import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def main() -> int:
    npm = shutil.which("npm.cmd") or shutil.which("npm")
    commands = [[sys.executable, f"tests/{name}.py"] for name in
                ("check_repo_policy", "check_resources", "check_code_security", "check_headers", "check_dependency_integrity", "check_history_media")]
    commands += [[npm, "run", "test:handlers"], [npm, "run", "check:types"],
                 ["node", "--test", "tests/release-config.test.mjs"],
                 [sys.executable, "tests/test_release_build.py"], [npm, "audit", "--json"]]
    commands += [["node", "--check", str(path.relative_to(ROOT))] for directory in ("js", "admin/js") for path in (ROOT / directory).glob("*.js")]
    results = []
    for command in commands:
        result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, encoding="utf-8", errors="replace")
        output = result.stdout + result.stderr
        results.append({"command": command, "exitCode": result.returncode, "output": output})
        print(f"{'PASS' if result.returncode == 0 else 'FAIL'}: {' '.join(command)}")
        if result.returncode:
            print(output)
    evidence = ROOT / "docs/evidence/security-release-20260905"
    evidence.mkdir(parents=True, exist_ok=True)
    (evidence / "gates.json").write_text(json.dumps(results, indent=2), encoding="utf-8")
    return int(any(result["exitCode"] for result in results))


if __name__ == "__main__":
    raise SystemExit(main())
