from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1]

class DesignIntegrationTests(unittest.TestCase):
    def test_assets_are_linked_in_correct_order(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn('href="supporter.css"', html)
        self.assertIn('href="design.css"', html)
        self.assertLess(html.index('href="supporter.css"'), html.index('href="design.css"'))
        self.assertIn('src="design.js" defer', html)

    def test_existing_interactive_hooks_remain(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        for marker in ('id="matchcenter-open"', 'id="matchcenter-close"',
                       'id="matchcenter-view"', 'id="table"', 'id="squad"',
                       'id="player-dialog"', 'id="next-match-card"'):
            self.assertIn(marker, html)
        for marker in ("AUTO:TABLE:START", "AUTO:FIXTURES-LEFT:START",
                       "AUTO:FIXTURES-RIGHT:START", "AUTO:SQUAD:START",
                       "AUTO:PLAYER-STATS:START"):
            self.assertIn(marker, html)

    def test_design_has_motion_accessibility_and_mobile_layout(self):
        css = (ROOT / "design.css").read_text(encoding="utf-8")
        js = (ROOT / "design.js").read_text(encoding="utf-8")
        self.assertIn("@media(max-width:620px)", css)
        self.assertIn("prefers-reduced-motion:reduce", css)
        self.assertIn("@keyframes hero-rise", css)
        self.assertIn(".design-reveal.is-visible", css)
        self.assertIn("IntersectionObserver", js)
        self.assertIn("prefers-reduced-motion", js)

    def test_html_ids_remain_unique(self):
        html = (ROOT / "index.html").read_text(encoding="utf-8")
        ids = re.findall(r'\bid="([^"]+)"', html)
        self.assertEqual(len(ids), len(set(ids)))

if __name__ == "__main__":
    unittest.main()
