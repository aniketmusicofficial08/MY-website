"""Read-only text-secret history scan and original metadata inventory. Never prints matches."""
from __future__ import annotations
import json
import subprocess
from pathlib import Path
from check_repo_policy import SECRET_PATTERNS, TEXT_SUFFIXES, ROOT

objects = subprocess.check_output(["git", "rev-list", "--objects", "--all"], cwd=ROOT).decode().splitlines()
findings = []
scanned = 0
for line in objects:
    oid, _, name = line.partition(" ")
    if Path(name).suffix.lower() not in TEXT_SUFFIXES:
        continue
    data = subprocess.check_output(["git", "cat-file", "blob", oid], cwd=ROOT).decode("utf-8", errors="replace")
    scanned += 1
    for label, pattern in SECRET_PATTERNS:
        if pattern.search(data):
            findings.append({"object": oid, "path": name, "kind": label})
originals = []
try:
    from PIL import Image
except ImportError:
    Image = None
for path in sorted((ROOT / "assets/media/originals").rglob("*")):
    if not path.is_file():
        continue
    entry = {"path": path.relative_to(ROOT).as_posix(), "bytes": path.stat().st_size}
    if path.suffix.lower() in (".jpg", ".jpeg", ".png") and Image:
        with Image.open(path) as image:
            exif = image.getexif()
            entry.update({"width": image.width, "height": image.height, "exifTags": len(exif), "gpsPresent": 34853 in exif})
    originals.append(entry)
report = {"textHistoryObjectsScanned": scanned, "secretFindings": findings, "originals": originals,
          "limitations": "Pattern-based text scan, not arbitrary binary secret detection; metadata inventory does not establish licences or private-content approval."}
evidence = ROOT / "docs/evidence/security-release-20260905/media-history.json"
evidence.parent.mkdir(parents=True, exist_ok=True)
evidence.write_text(json.dumps(report, indent=2), encoding="utf-8")
print(f"{'FAIL' if findings else 'PASS'}: {scanned} historical text objects scanned; {len(findings)} pattern findings; {len(originals)} originals retained")
raise SystemExit(bool(findings))
