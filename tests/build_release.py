"""Create a fresh deploy directory from a public-file allow-list and verified domain inputs."""
from __future__ import annotations
import json
import os
import re
import shutil
import sys
from pathlib import Path
from urllib.parse import urljoin, urlparse
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent


def build(destination: Path, origin: str, site_key: str) -> None:
    parsed = urlparse(origin)
    if parsed.scheme != "https" or origin != f"https://{parsed.netloc}" or not parsed.hostname or parsed.username:
        raise ValueError("PRODUCTION_URL requires a verified HTTPS origin without a trailing slash")
    if not site_key or re.match(r"^(1x|2x|3x)0{20,}", site_key):
        raise ValueError("TURNSTILE_SITE_KEY requires a production public key")
    destination = destination.resolve()
    if destination.exists():
        raise ValueError("Output must be a new directory; existing artifacts are never overwritten")
    destination.mkdir(parents=True)
    for directory in ("css", "js", "admin", "assets"):
        shutil.copytree(ROOT / directory, destination / directory,
                        ignore=shutil.ignore_patterns("originals", "manifest.json"))
    pages = ("index.html", "feedback.html", "ahmedabad-live-singer-band.html")
    for page in pages:
        text = (ROOT / page).read_text(encoding="utf-8")
        text = re.sub(r'(<meta property="og:(?:url|image)" content=")([^"]+)(")',
                      lambda m: m[1] + escape(urljoin(origin + "/", m[2]), {'"': '&quot;'}) + m[3], text)
        text = re.sub(r'(<link rel="canonical" href=")([^"]+)(")',
                      lambda m: m[1] + urljoin(origin + "/", m[2]) + m[3], text)
        (destination / page).write_text(text, encoding="utf-8")
    shutil.copy2(ROOT / "_headers", destination / "_headers")
    urls = [origin + ("/" if page == "index.html" else "/" + page) for page in pages]
    (destination / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
                                            "".join(f"<url><loc>{escape(url)}</loc></url>" for url in urls) + "</urlset>\n")
    (destination / "robots.txt").write_text("User-agent: *\nAllow: /\nDisallow: /admin/\nSitemap: " + origin + "/sitemap.xml\n")
    (destination / "js/booking-security-config.js").write_text("window.BOOKING_SECURITY = Object.freeze(" +
        json.dumps({"turnstileSiteKey": site_key}) + ");\n")
    print("PASS: public artifact generated; source originals, backend, tests and credentials excluded")


if __name__ == "__main__":
    try:
        build(Path(sys.argv[1]), os.environ.get("PRODUCTION_URL", ""), os.environ.get("TURNSTILE_SITE_KEY", ""))
    except (ValueError, IndexError) as error:
        print(f"BLOCKED: {error}", file=sys.stderr)
        raise SystemExit(2)
