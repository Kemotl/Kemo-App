"""Second round: Ripple (16), Prism (17) and combinations. Marks stay inside Android's safe circle."""
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright

out = Path(__file__).resolve().parent.parent / "icons"
V, L, N, W, P, C = "url(#v)", "#c9f73a", "#150d38", "#f6f4ff", "#ff5fa8", "#42dbe0"


def rings(cx, cy, radii, color, w=5, fade=.27):
    return "".join(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{color}" stroke-width="{w}" opacity="{1 - i * fade:.2f}"/>' for i, r in enumerate(radii))


def prism(k=1.0, dx=0, dy=0):
    """Rounded glass triangle with light splitting inside it."""
    return (f'<g transform="translate({50 + dx} {50 + dy}) scale({k}) translate(-50 -50)"><clipPath id="t"><path d="M45.500 23.500a5.200 5.200 0 0 1 9 0L80 68.500a5.200 5.200 0 0 1-4.500 7.800H24.500a5.200 5.200 0 0 1-4.500-7.800z"/></clipPath>'
            f'<g clip-path="url(#t)"><rect width="100" height="100" fill="{V}"/><path d="M50 15V80H10z" fill="#fff" opacity=".3"/><path d="M50 48 38 80h10z" fill="{C}"/><path d="M50 48 48 80h14z" fill="{P}"/><path d="M50 48 62 80h28z" fill="{L}"/></g></g>')


ICONS = [
    ("16A", "Ripple", C, rings(50, 50, (18.5, 29.5), N, 5.5, .4) + f'<circle cx="50" cy="50" r="9.500" fill="{N}"/>'),
    ("16B", "Ripple, app colors", V, rings(50, 50, (18.5, 29.5), W, 5.5, .4) + f'<circle cx="50" cy="50" r="9.500" fill="{L}"/>'),
    ("16C", "Ripple chat", N, rings(50, 50, (20, 30.5), V, 5.5, .35) + f'<path d="M50 38.500c7.500 0 13 5 13 11s-5.500 11-13 11c-1.500 0-3-.2-4.200-.6L38.500 63l1.700-5.600c-2-2-3.200-4.800-3.200-7.900 0-6 5.500-11 13-11z" fill="{L}"/>'),
    ("17A", "Prism", N, prism(1, 0, -2)),
    ("17B", "Prism, light", W, prism(1, 0, -2)),
    ("17C", "Prism beam", N, f'<path d="M14 57 40 47" stroke="{W}" stroke-width="4" stroke-linecap="round"/><path d="M60 46 88 50" stroke="{C}" stroke-width="4.500" stroke-linecap="round"/><path d="M61 51 87 60" stroke="{P}" stroke-width="4.500" stroke-linecap="round"/><path d="M62 56 85 69" stroke="{L}" stroke-width="4.500" stroke-linecap="round"/>' + '<path d="M46.200 27.500a4.400 4.400 0 0 1 7.600 0L72.500 64a4.400 4.400 0 0 1-3.800 6.600H31.300a4.400 4.400 0 0 1-3.800-6.600z" fill="url(#v)"/><path d="M50 25.300v45.300H31.300a4.400 4.400 0 0 1-3.800-6.600L46.200 27.500a4.400 4.400 0 0 1 3.800-2.200z" fill="#fff" opacity=".25"/>'),
    ("MIX 1", "Prism in a ripple", N, rings(50, 50, (31.5,), V, 3.8) + f'<circle cx="50" cy="50" r="26" fill="none" stroke="{W}" stroke-width="1.600" opacity=".35"/>' + prism(.62, 0, -2.500)),
    ("MIX 2", "Ripple in a prism", N, '<clipPath id="q"><path d="M45.500 23.500a5.200 5.200 0 0 1 9 0L80 68.500a5.200 5.200 0 0 1-4.500 7.800H24.500a5.200 5.200 0 0 1-4.500-7.800z"/></clipPath><g transform="translate(0 -2)" clip-path="url(#q)">' + f'<rect width="100" height="100" fill="{V}"/>' + rings(50, 58, (15, 26, 37), W, 5, .22) + f'<circle cx="50" cy="58" r="7.500" fill="{L}"/></g>'),
]
DEFS = '<svg width="0" height="0" style="position:absolute"><defs><linearGradient id="v" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#a994ff"/><stop offset="1" stop-color="#5b3df5"/></linearGradient></defs></svg>'


def svg(i, size, radius):
    _, _, bg, art = ICONS[i]
    for key in ("t", "q"):  # clip ids must be unique per drawing
        art = art.replace(f'id="{key}"', f'id="{key}{i}{size}"').replace(f"url(#{key})", f"url(#{key}{i}{size})")
    return f'<svg viewBox="0 0 100 100" style="width:{size}px;height:{size}px;border-radius:{radius};display:block"><rect width="100" height="100" fill="{bg}"/>{art}</svg>'


async def main():
    big = "".join(f'<figure>{svg(i, 250, "28%")}<figcaption><b>{x[0]}</b> {x[1]}</figcaption></figure>' for i, x in enumerate(ICONS))
    small = "".join(f'<figure>{svg(i, 62, "50%")}<figcaption>{x[0]}</figcaption></figure>' for i, x in enumerate(ICONS))
    css = "body{margin:0;background:#201d2c;color:#fff;font:500 20px 'Chakra Petch',sans-serif;padding:32px;width:max-content}figure{margin:0}figcaption{padding-top:10px}.a{display:grid;grid-template-columns:repeat(4,250px);gap:28px 32px}.b{display:grid;grid-template-columns:repeat(8,62px);justify-content:space-between;margin-top:34px;padding:22px 30px;border-radius:24px;background:linear-gradient(120deg,#2b5876,#7a4a86);font-size:15px;text-align:center}"
    f = out / "icons-final.html"
    f.write_text(f'<!DOCTYPE html><html lang="en"><meta charset="utf-8"><title>Ripple and Prism icons</title><link href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;700&display=swap" rel="stylesheet"><style>{css}</style>{DEFS}<div class="a">{big}</div><div class="b">{small}</div></html>', encoding="utf-8")
    async with async_playwright() as pw:
        b = await pw.chromium.launch(channel="chrome")
        p = await b.new_page(viewport={"width": 1180, "height": 800}, device_scale_factor=1.25)
        await p.goto(f.as_uri())
        await p.evaluate("document.fonts.ready.then(()=>1)")
        await p.screenshot(path=str(out / "icons-final.png"), full_page=True)
        await b.close()

asyncio.run(main())
