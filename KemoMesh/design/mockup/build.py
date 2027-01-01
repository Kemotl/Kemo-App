"""Builds ../prototype.html and the app's own page from template.html, app.css, app.js and filters.svg (the glass filters from kemo-search)."""
import re
from pathlib import Path

here = Path(__file__).resolve().parent
filters = (here / "filters.svg").read_text(encoding="utf-8")
html = (here / "template.html").read_text(encoding="utf-8")
for mark, text in {
    "<!--FILTERS-->": filters,
    "/*APPCSS*/": (here / "app.css").read_text(encoding="utf-8"),
    "/*DOCKJS*/": (here / "dock.js").read_text(encoding="utf-8"),
    "/*APPJS*/": (here / "stickers.js").read_text(encoding="utf-8") + (here / "app.js").read_text(encoding="utf-8"),
}.items():
    assert html.count(mark) == 1, mark
    html = html.replace(mark, text)
(here.parent / "prototype.html").write_text(html.replace("/*NATIVEJS*/", ""), encoding="utf-8")
print("built prototype.html,", len(html), "characters")

# The app works offline, so it carries its fonts and loads nothing from the internet.
assets = here.parents[1] / "app/src/main/assets"
page, n = re.subn(r'<link rel="preconnect"[^>]*>\s*<link href="https://fonts[^>]*>', '<link href="fonts/fonts.css" rel="stylesheet">', html)
assert n == 1
page = page.replace("/*NATIVEJS*/", "".join((here / f).read_text(encoding="utf-8") for f in ("native.js", "games.js", "ai.js", "story.js", "more.js", "kit3.js", "strike.js", "play3.js", "play4.js", "arena.js", "together.js", "layers.js"))).replace("design prototype", "").replace("<title>Buzz </title>", "<title>Buzz</title>")
assert "https://fonts" not in page
(assets / "index.html").write_text(page, encoding="utf-8", newline="\n")
print("built the app page")
