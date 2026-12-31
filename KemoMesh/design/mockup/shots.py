"""Pictures of the real app page with a stand-in engine.  py -3 shots.py <folder> <file with steps> [390x844]
Each step is a line:  name | javascript to run first | milliseconds to wait.  A name of "-" takes no picture.
Every picture is also put side by side in board.png. Prints page errors."""
import asyncio, functools, http.server, json, sys, threading, time
from pathlib import Path
from PIL import Image
from playwright.async_api import async_playwright

here = Path(__file__).resolve().parent
assets = here.parents[1] / "app/src/main/assets"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
out = Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
steps = [[x.strip() for x in line.split(" | ")] for line in Path(sys.argv[2]).read_text(encoding="utf-8").splitlines() if line.strip()]
W, H = (int(x) for x in (sys.argv[3] if len(sys.argv) > 3 else "390x844").split("x"))
now = int(time.time() * 1000)


def msg(i, me, text): return {"id": i, "me": me, "k": "text", "text": text, "name": "", "size": 0, "mime": "", "got": 0, "dur": 0, "at": now - 9000000 + len(text) * 60000, "st": 3, "here": True}


people = [("omar", "Omar", "#0f7f8c", True, "Joining now, sending you the videos"), ("salma", "Salma", "#b0336f", True, "عاملة إيه؟ نتقابل بكرة؟"),
          ("youssef", "Youssef", "#a4561c", False, "Got the file, thanks"), ("nour", "Nour", "#5a4bd0", True, "See you at the club")]
contacts = [{"id": u, "user": u, "name": n, "color": c, "on": o, "near": u == "omar", "unread": 2 if u == "salma" else 0, "safety": "12345 67890",
             "msgs": [msg(u + "1", True, "Hey! Are we still on for tonight?"), msg(u + "2", False, t)]} for u, n, c, o, t in people]


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(channel="chrome", args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        p = await b.new_page(viewport={"width": W, "height": H})
        errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        p.on("console", lambda c: errors.append(c.text) if c.type == "error" and "ERR_" not in c.text and "404" not in c.text else None)

        async def engine(raw):
            q = json.loads(raw)
            r = {"t": "answer", "n": q["n"], "ok": True}
            c = q["c"]
            if c == "boot": r.update(email="a@b.co", me={"user": "kemo", "name": "Kemo", "color": "#5b3df5"}, cloud=True, hasOnline=True, requests=[], sent=[], calls=[], peers=[], contacts=contacts)
            if c == "update_check": r["found"] = False
            if c == "specs": r.update(ram=8000, low=False, cores=8, sdk=35, perf=34, hz=60, ghz=2900, saver=False)
            if c == "sounds": r.update(ring="ring_ripple", note="note_drop", rings=["ring_ripple"], notes=["note_drop"])
            if c == "settings": r.update(version="test", battery=True, notify=True)
            if c == "stories": r["list"] = []
            r.update(await p.evaluate("q=>window.fakeAnswer?.(q)||{}", q))
            await p.evaluate("e=>fromEngine(e)", r)

        await p.expose_function("toEngine", lambda raw: asyncio.ensure_future(engine(raw)) and None)
        await p.add_init_script("window.buzz={postMessage:s=>toEngine(s)};localStorage.setItem('asked','1')")
        await p.goto(f"http://127.0.0.1:{srv.server_port}/index.html")
        await p.wait_for_function("here==='chats'")
        await p.wait_for_timeout(1200)
        shots = []
        for name, js, *ms in steps:
            try:
                r = await p.evaluate("async js=>{const r=await eval(js);return typeof r==='object'?null:r}", "(async()=>{" + js + "})()")
                if r is not None: print(name, r)
            except Exception as e:
                errors.append(f"{name}: {e}"[:400])
            await p.wait_for_timeout(int(ms[0]) if ms else 900)
            if name != "-":
                shots.append(out / f"{name}.png")
                await p.screenshot(path=str(shots[-1]))
        print("errors", errors)
        await b.close()
    if shots:
        n = min(5, len(shots))
        board = Image.new("RGB", (n * (W + 8), -(-len(shots) // n) * (H + 8)))
        for i, f in enumerate(shots): board.paste(Image.open(f), (i % n * (W + 8), i // n * (H + 8)))
        board.save(out / "board.png")

asyncio.run(main())
