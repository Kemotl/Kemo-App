"""How long the slow moments take on a weak phone: the app's real page, 40 chats, and a processor slowed down six times.
Run: py -3 check_speed.py [label]   Prints milliseconds of blocked screen for each moment; lower is smoother."""
import asyncio, functools, http.server, json, sys, threading
from pathlib import Path
from playwright.async_api import async_playwright

assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
PHONES = {"nova7i": dict(ram=7600, low=False, cores=8, sdk=29, perf=0, hz=60, ghz=2270, saver=False), "oppoA5": dict(ram=2800, low=False, cores=8, sdk=27, perf=0, hz=60, ghz=1800, saver=False)}
now = 1798000000000
def msg(c, i): return {"id": f"m{c}_{i}", "me": i % 3 == 0, "k": "text" if i % 7 else "voice", "text": f"message {i} from chat {c} " + "words " * (i % 9), "name": "", "size": 5, "mime": "audio/webm" if i % 7 == 0 else "", "got": 5, "dur": 9, "lv": [.5] * 30, "at": now + i * 60000 + c * 1000, "st": 3, "here": True}
contacts = [{"id": f"c{c}", "user": f"user{c}", "name": f"Friend {c}", "color": "#0f7f8c", "on": False, "near": False, "unread": 0, "msgs": [msg(c, i) for i in range(60)]} for c in range(40)]

async def run(b, name, specs):
    p = await b.new_page(viewport={"width": 360, "height": 780}, device_scale_factor=2)
    errors = []; p.on("pageerror", lambda e: errors.append(str(e)))
    async def engine(raw):
        m = json.loads(raw); r = {"t": "answer", "n": m["n"], "ok": True}
        if m["c"] == "boot": r.update(email="a@b.co", me={"user": "ann", "name": "Ann", "color": "#5b3df5"}, cloud=True, hasOnline=True, requests=[], sent=[], calls=[], peers=[], contacts=contacts)
        if m["c"] == "update_check": r["found"] = False
        if m["c"] == "specs": r.update(specs)
        if m["c"] == "sounds": r.update(ring="ring_ripple", note="note_drop", rings=[], notes=[])
        if m["c"] == "settings": r.update(version="test", battery=True, notify=True)
        if m["c"] == "stories": r["list"] = []
        await p.evaluate("e=>fromEngine(e)", r)
    await p.expose_function("toEngine", lambda raw: asyncio.ensure_future(engine(raw)) and None)
    await p.add_init_script("""window.buzz={postMessage:s=>toEngine(s)};localStorage.setItem('asked','1');window.busy=0;new PerformanceObserver(l=>{for(const e of l.getEntries())window.busy+=e.duration-50}).observe({type:'longtask',buffered:true})""")
    cdp = await p.context.new_cdp_session(p); await cdp.send("Emulation.setCPUThrottlingRate", {"rate": 6})
    out = {}
    async def moment(what, js, ms=900):
        await p.evaluate("window.busy=0"); t = await p.evaluate("async js=>{const t=performance.now();await eval(js);return performance.now()-t}", f"(async()=>{{{js}}})()")
        await p.wait_for_timeout(ms); out[what] = f"{t:.0f}/{await p.evaluate('window.busy'):.0f}"
    await p.goto(f"http://127.0.0.1:{srv.server_port}/index.html"); await p.wait_for_function("here==='chats'", timeout=30000); await p.wait_for_timeout(1500)
    out["start"] = f"{await p.evaluate('window.busy'):.0f}"
    await moment("40 friends come online", "for(let i=0;i<40;i++)fromEngine({t:'presence',chat:'c'+i,on:true,near:false})")
    await moment("10 messages arrive", f"for(let i=0;i<10;i++)fromEngine({{t:'msg',chat:'c'+i,msg:{json.dumps(msg(1, 70))}}})")
    await moment("open a chat", "await openChat('c5')")
    await moment("5 messages in the open chat", f"for(let i=0;i<5;i++)fromEngine({{t:'msg',chat:'c5',msg:{{...{json.dumps(msg(5, 80))},id:'z'+i}}}})")
    await moment("back to chats", "go('chats')")
    await moment("style tab", "go('style')"); await moment("me tab", "go('me')")
    # What drawing costs: milliseconds of painting and layering for one second of movement, taken from Chrome's own trace.
    # Heavy glass, blur and moving pictures show up here. A phone has about 1000 ms a second for everything.
    await cdp.send("Emulation.setCPUThrottlingRate", {"rate": 1}); cost = {}
    WORK = {"RasterTask", "GPUTask", "DirectRenderer::DrawFrame", "SkiaRenderer::FinishDrawingFrame", "Paint", "UpdateLayoutTree", "Layout", "Layerize", "PrePaint"}
    async def during(what, act):
        await b.start_tracing(page=p, categories=["cc", "gpu", "viz", "toplevel", "devtools.timeline", "disabled-by-default-devtools.timeline"])
        await asyncio.gather(p.wait_for_timeout(1000), act())
        ev = json.loads(await b.stop_tracing())["traceEvents"]
        cost[what] = round(sum(e.get("dur", 0) for e in ev if e.get("name") in WORK) / 1000)
    async def still(): pass
    async def js(t): await p.evaluate(t)
    async def drag():
        r = await p.locator("#dock").bounding_box(); y = r["y"] + 30; await p.mouse.move(r["x"] + 30, y); await p.mouse.down()
        for i in range(45): await p.mouse.move(r["x"] + 30 + (i % 25) * 12, y); await p.wait_for_timeout(16)
        await p.mouse.up()
    await p.evaluate("go('chats')"); await p.wait_for_timeout(900)
    await during("chats, still", still)
    await during("chats, scrolling", lambda: js("(async()=>{const e=$('#chats');for(let i=0;i<55;i++){e.scrollTop=(i%45)*30;await wait(16)}})()"))
    await during("dragging the menu", drag); await p.wait_for_timeout(600)
    await p.evaluate("openChat('c5')"); await p.wait_for_timeout(900)
    await during("chat, scrolling", lambda: js("(async()=>{for(let i=0;i<55;i++){msgs.scrollTop=3000-(i%45)*40;await wait(16)}})()"))
    await during("opening a sheet", lambda: js("void sheet('x','<p>y</p>')"))
    out["drawing cost"] = cost
    out["level"] = await p.evaluate("[document.documentElement.dataset.gfx,S.motion,S.move,document.documentElement.className].join(' ')")
    out["errors"] = errors; await p.close(); return name, out

async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(channel="chrome")
        for name, specs in PHONES.items(): # one at a time: they would slow each other down
            n, o = await run(b, name, specs); print(sys.argv[1] if len(sys.argv) > 1 else "", n, "(script ms / blocked ms)"); [print(f"   {k}: {v}") for k, v in o.items()]
        await b.close()
asyncio.run(main())
