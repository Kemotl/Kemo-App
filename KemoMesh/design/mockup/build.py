"""Builds ../prototype.html from template.html, app.css, app.js and filters.svg (the glass filters from kemo-search)."""
from pathlib import Path

here = Path(__file__).resolve().parent
filters = (here / "filters.svg").read_text(encoding="utf-8")
html = (here / "template.html").read_text(encoding="utf-8")
for mark, text in {
    "<!--FILTERS-->": filters,
    "/*APPCSS*/": (here / "app.css").read_text(encoding="utf-8"),
    "/*APPJS*/": (here / "app.js").read_text(encoding="utf-8"),
}.items():
    assert html.count(mark) == 1, mark
    html = html.replace(mark, text)
(here.parent / "prototype.html").write_text(html, encoding="utf-8")
print("built prototype.html,", len(html), "characters")
