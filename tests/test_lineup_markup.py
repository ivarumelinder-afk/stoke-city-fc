from pathlib import Path
import re
html = Path("index.html").read_text(encoding="utf-8")
assert 'href="#bygg-elva"' in html
assert 'id="bygg-elva"' in html
assert 'id="lineup-formation"' in html
assert 'id="lineup-pitch"' in html
assert 'id="lineup-player-pool"' in html
assert 'href="lineup.css"' in html
assert 'src="lineup.js" defer' in html
ids = re.findall(r'\bid="([^"]+)"', html)
assert len(ids) == len(set(ids)), "Dubbla HTML-id:n"
print("Startelva: HTML, nav, CSS/JS-kopplingar och unika ID:n OK")