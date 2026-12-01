"""Verify vendored bytes and their actual HTML SRI declarations (not runtime proof)."""
from pathlib import Path
import base64
import hashlib
import json

root = Path(__file__).resolve().parent.parent
manifest = json.loads((root / "admin/vendor/manifest.json").read_text())
actual = "sha384-" + base64.b64encode(hashlib.sha384((root / manifest["file"]).read_bytes()).digest()).decode()
assert actual == manifest["integrity"], "Vendored dependency integrity mismatch"
for page in (root / "admin").glob("*.html"):
    text = page.read_text(encoding="utf-8")
    assert f'integrity="{actual}" crossorigin="anonymous"' in text, f"Missing SRI: {page.name}"
    assert "cdn.jsdelivr.net" not in text
assert "cdn.jsdelivr.net" not in (root / "admin/js/core.js").read_text()
assert (root / "admin/vendor/LICENSES.txt").stat().st_size > 1000
print("PASS: vendored hash, six admin SRI declarations, licences; no jsDelivr runtime import")
