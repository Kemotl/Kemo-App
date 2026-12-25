"""Draws the app icon ideas and renders two boards. Marks stay inside Android's safe circle (17 to 83 of 100)."""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright

out = Path(__file__).resolve().parent.parent / "icons"
out.mkdir(exist_ok=True)
BUB = "M50 21c18 0 32 12 32 27S68 75 50 75c-4 0-7-.5-10-1.400L25 81l3.500-14C21.500 62 18 55.500 18 48c0-15 14-27 32-27z"
V, L, N, W, P, C = "url(#v)", "#c9f73a", "#150d38", "#f6f4ff", "#ff5fa8", "#42dbe0"

# name, background, drawing
ICONS = [
    ("Bolt", N, f'<path d="{BUB}" fill="{V}"/><path d="M57 27 37 51h12l-6 19 21-27H51z" fill="{L}"/>'),
    ("Merge", V, f'<g filter="url(#goo)"><circle cx="38" cy="56" r="19" fill="{W}"/><circle cx="65" cy="41" r="13.500" fill="{W}"/></g>'),
    ("Rise", N, f'<g filter="url(#goo)" fill="{L}"><rect x="19" y="59" width="62" height="19" rx="9.500"/><rect x="45" y="44" width="10" height="20"/><circle cx="50" cy="35" r="14"/></g>'),
    ("Half full", W, f'<clipPath id="b"><path d="{BUB}"/></clipPath><path d="{BUB}" fill="#d9d0ff"/><g clip-path="url(#b)"><path d="M10 50c10-9 20-9 30 0s20 9 30 0 20-6 25-3v45H10z" fill="{V}"/></g>'),
    ("Panes", N, f'<rect x="21" y="21" width="40" height="40" rx="13" fill="{V}"/><rect x="39" y="39" width="40" height="40" rx="13" fill="{L}" opacity=".9"/><path d="M39 52a13 13 0 0 1 13-13h9v9a13 13 0 0 1-13 13h-9z" fill="{W}"/>'),
    ("Signal", V, f'<g fill="none" stroke="{W}" stroke-width="7.500" stroke-linecap="round"><path d="M22 47a39 39 0 0 1 56 0"/><path d="M33 58a24 24 0 0 1 34 0"/></g><path d="M50 60c8 0 11 5 11 10s-4.500 9-11 9c-2 0-3 0-4.500-.6L38 81l2-6c-1-1.500-1.500-3-1.500-5 0-5 3.500-10 11.500-10z" fill="{L}"/>'),
    ("Hello", L, f'<path d="{BUB}" fill="{N}"/><g fill="{L}"><rect x="37" y="37" width="7" height="13" rx="3.500"/><rect x="56" y="37" width="7" height="13" rx="3.500"/></g><path d="M37 57c7 8 19 8 26 0" fill="none" stroke="{L}" stroke-width="5" stroke-linecap="round"/>'),
    ("K drop", N, f'<rect x="26" y="22" width="14" height="56" rx="7" fill="{V}"/><g filter="url(#goo)" fill="{L}"><circle cx="66" cy="32" r="9"/><circle cx="66" cy="68" r="9"/><circle cx="50" cy="50" r="8"/><path d="M50 45 66 28v9L54 50l12 13v9L50 55z"/></g>'),
    ("Loop", W, f'<path d="M50 50c-7-10-13-15-20-15a15 15 0 0 0 0 30c7 0 13-5 20-15s13-15 20-15a15 15 0 0 1 0 30c-7 0-13-5-20-15z" fill="none" stroke="{V}" stroke-width="11" stroke-linejoin="round"/><circle cx="70" cy="50" r="5" fill="{P}"/>'),
    ("Fly", C, f'<path d="M20 47 79 22 62 78 48 60z" fill="{N}"/><path d="M48 60 79 22 40 54l-1 20z" fill="{W}"/>'),
    ("Buddy", V, f'<path d="M50 18c13 15 25 26 25 40a25 25 0 0 1-50 0c0-14 12-25 25-40z" fill="{W}"/><circle cx="41" cy="57" r="5" fill="{N}"/><circle cx="59" cy="57" r="5" fill="{N}"/><path d="M44 68c4 4 8 4 12 0" stroke="{N}" stroke-width="4" fill="none" stroke-linecap="round"/>'),
    ("Orbit", N, f'<circle cx="50" cy="50" r="16" fill="{V}"/><ellipse cx="50" cy="50" rx="33" ry="13" transform="rotate(-28 50 50)" fill="none" stroke="{W}" stroke-width="5"/><path d="M36 42a16 16 0 0 1 28 0z" fill="{V}"/><circle cx="77" cy="33" r="7.500" fill="{L}"/>'),
    ("Spark", P, f'<path d="{BUB}" fill="{W}"/><path d="M50 29c2.500 12 7 16.500 19 19-12 2.500-16.500 7-19 19-2.500-12-7-16.500-19-19 12-2.500 16.500-7 19-19z" fill="{P}"/>'),
    ("Voice", N, f'<g fill="{L}"><rect x="19" y="42" width="8" height="16" rx="4"/><rect x="32.500" y="31" width="8" height="38" rx="4"/><rect x="46" y="20" width="8" height="60" rx="4" fill="{W}"/><rect x="59.500" y="33" width="8" height="34" rx="4"/><rect x="73" y="43" width="8" height="14" rx="4"/></g>'),
    ("Quote", V, f'<g fill="{L}"><path d="M46 30c-3 13-4 17-4 25a12.500 12.500 0 1 1-13-12.500c4 0 8-4 17-12.500z"/><path d="M78 30c-3 13-4 17-4 25a12.500 12.500 0 1 1-13-12.500c4 0 8-4 17-12.500z"/></g>'),
    ("Ripple", C, f'<g fill="none" stroke="{N}"><circle cx="50" cy="50" r="30" stroke-width="5" opacity=".45"/><circle cx="50" cy="50" r="20" stroke-width="6" opacity=".75"/></g><circle cx="50" cy="50" r="10" fill="{N}"/>'),
    ("Prism", N, f'<path d="M50 20 82 74H18z" fill="{V}"/><path d="M50 20 50 74H18z" fill="{W}" opacity=".32"/><path d="M50 47l31.500 27H58z" fill="{L}"/><path d="M50 47 58 74H46z" fill="{P}"/>'),
    ("Halo", V, f'<ellipse cx="50" cy="29" rx="23" ry="8" fill="none" stroke="{L}" stroke-width="6"/><path d="M50 42c14 0 25 8 25 19S64 80 50 80c-3 0-5.500-.4-8-1l-12 4 3-10c-5-3-8-7-8-12 0-11 11-19 25-19z" fill="{W}"/>'),
    ("Night", N, f'<path d="M57 19a31 31 0 1 0 24 42A27 27 0 0 1 57 19z" fill="{V}"/><g fill="{L}"><circle cx="58" cy="46" r="4.500"/><circle cx="70" cy="46" r="4.500"/><circle cx="46" cy="46" r="4.500"/></g>'),
    ("Bloom", W, f'<g fill="{V}">' + "".join(f'<circle cx="50" cy="32" r="14" transform="rotate({a} 50 50)"/>' for a in range(0, 360, 72)) + f'</g><circle cx="50" cy="50" r="10" fill="{L}"/>'),
    ("Overlap", L, f'<circle cx="39" cy="50" r="21" fill="{N}"/><circle cx="61" cy="50" r="21" fill="{V}"/><path d="M50 32a21 21 0 0 1 0 36 21 21 0 0 1 0-36z" fill="{W}"/>'),
    ("Comet", N, f'<path d="M21 79C25 52 40 32 58 25l17 17C68 60 48 75 21 79z" fill="{V}"/><path d="M33 68c4-15 12-26 24-33l8 8C58 55 47 64 33 68z" fill="{P}"/><circle cx="65" cy="35" r="15" fill="{L}"/>'),
    ("Tide", V, f'<g fill="none" stroke-width="9" stroke-linecap="round"><path d="M21 38c9-11 19-11 29 0s20 11 29 0" stroke="{W}"/><path d="M21 61c9-11 19-11 29 0s20 11 29 0" stroke="{L}"/></g>'),
    ("Private", W, f'<path d="{BUB}" fill="{V}"/><circle cx="50" cy="43" r="8.500" fill="{L}"/><path d="M46 46h8l4 17H42z" fill="{L}"/>'),
]
DEFS = """<svg width="0" height="0" style="position:absolute"><defs><linearGradient id="v" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#a994ff"/><stop offset="1" stop-color="#5b3df5"/></linearGradient>
<filter id="goo" x="-20%" y="-20%" width="140%" height="140%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="3.200"/><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 26 -11"/></filter></defs></svg>"""


def svg(i, size, radius):
    name, bg, art = ICONS[i]
    gloss = "" if bg == W else '<path d="M0 0H100V34C70 46 30 46 0 34z" fill="#fff" opacity=".07"/>'
    return f'<svg viewBox="0 0 100 100" style="width:{size}px;height:{size}px;border-radius:{radius};display:block"><rect width="100" height="100" fill="{bg}"/>{gloss}{art}</svg>'


async def main():
    cells = "".join(f'<figure>{svg(i, 190, "28%")}<figcaption><b>{i + 1}</b> {ICONS[i][0]}</figcaption></figure>' for i in range(len(ICONS)))
    small = "".join(f'<figure>{svg(i, 64, "50%")}<figcaption>{i + 1}</figcaption></figure>' for i in range(len(ICONS)))
    css = "body{margin:0;background:#201d2c;color:#fff;font:500 19px 'Chakra Petch',sans-serif;padding:32px;width:max-content}figure{margin:0}figcaption{padding-top:9px}.a{display:grid;grid-template-columns:repeat(6,190px);gap:28px 30px}.b{display:grid;grid-template-columns:repeat(12,64px);gap:16px 46px;margin-top:34px;padding:24px;border-radius:24px;background:linear-gradient(120deg,#2b5876,#7a4a86);font-size:15px;text-align:center}h2{font-size:21px;margin:34px 0 -20px}"
    page = f'<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>App icon ideas</title><link href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;700&display=swap" rel="stylesheet"><style>{css}</style>{DEFS}<div class="a">{cells}</div><h2>Real size on a phone with round icons</h2><div class="b">{small}</div></html>'
    f = out / "icons.html"
    f.write_text(page, encoding="utf-8")
    async with async_playwright() as pw:
        b = await pw.chromium.launch(channel="chrome")
        p = await b.new_page(viewport={"width": 1360, "height": 900}, device_scale_factor=1.25)
        await p.goto(f.as_uri())
        await p.evaluate("document.fonts.ready.then(()=>1)")
        await p.screenshot(path=str(out / "icons.png"), full_page=True)
        await b.close()

asyncio.run(main())
