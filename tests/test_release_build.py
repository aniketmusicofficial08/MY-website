from __future__ import annotations
import json
import tempfile
import unittest
from pathlib import Path
from build_release import build


class ReleaseBuildTests(unittest.TestCase):
    def test_public_allow_list_and_metadata(self) -> None:
        with tempfile.TemporaryDirectory() as temporary:
            destination = Path(temporary) / "public"
            build(destination, "https://release.example.invalid", "synthetic-public-key")
            self.assertFalse((destination / "assets/media/originals").exists())
            for forbidden in ("node_modules", ".env", "supabase", "tests", "docs", ".git"):
                self.assertFalse((destination / forbidden).exists())
            self.assertIn('content="https://release.example.invalid/"', (destination / "index.html").read_text(encoding="utf-8"))
            self.assertIn("https://release.example.invalid/sitemap.xml", (destination / "robots.txt").read_text())
            self.assertEqual(len(list((destination / "assets/media/videos").rglob("*.mp4"))), 13)
            self.assertIn("synthetic-public-key", (destination / "js/booking-security-config.js").read_text())
            with self.assertRaises(ValueError):
                build(destination, "https://release.example.invalid", "synthetic-public-key")

    def test_missing_domain_or_key_blocks(self) -> None:
        for origin, key in (("", "key"), ("http://localhost", "key"), ("https://site.example.invalid", "")):
            with self.assertRaises(ValueError):
                build(Path("unused-output"), origin, key)


if __name__ == "__main__":
    unittest.main()
