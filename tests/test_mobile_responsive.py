from pathlib import Path
import unittest


class MobileResponsiveStylesTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = Path("index.html").read_text(encoding="utf-8")
        cls.css = Path("mobile.css").read_text(encoding="utf-8")

    def test_mobile_stylesheet_is_loaded_after_existing_styles(self):
        glass = self.html.index('href="liquid-glass.css"')
        mobile = self.html.index('href="mobile.css')
        self.assertGreater(mobile, glass)

    def test_mobile_navigation_has_touch_sized_controls(self):
        self.assertIn("header nav.open", self.css)
        self.assertIn("min-height:44px", self.css)
        self.assertIn(".nav-group-links", self.css)

    def test_main_sections_reflow_on_small_screens(self):
        for selector in (".next-match-card", ".feature-grid", ".lineup-layout", ".about"):
            self.assertIn(selector, self.css)
        self.assertIn("@media(max-width:700px)", self.css)
        self.assertIn("@media(max-width:420px)", self.css)

    def test_mobile_hero_stacks_content_and_hides_decorative_siblings(self):
        self.assertIn("flex-direction:column", self.css)
        self.assertIn(".hero>div:not(.hero-content)", self.css)
        self.assertIn(".hero-watermark,.hero-index{display:none!important}", self.css)
        self.assertIn(".hero .hero-actions .btn", self.css)

    def test_tables_keep_local_horizontal_scrolling(self):
        self.assertIn(".table-scroll", self.css)
        self.assertIn("overflow-x:auto", self.css)
        self.assertIn("overscroll-behavior-inline:contain", self.css)

    def test_narrow_viewports_prevent_page_level_horizontal_overflow(self):
        self.assertIn("overflow-x:clip", self.css)
        self.assertIn("min-width:0", self.css)


if __name__ == "__main__":
    unittest.main()
