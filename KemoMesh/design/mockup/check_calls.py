"""Two copies of the app's real page call each other in Chrome, with a fake camera and microphone. A small stand-in replaces the Android engine."""
import asyncio, functools, http.server, json, sys, threading
from pathlib import Path
from playwright.async_api import async_playwright

assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"
shots = Path(sys.argv[1]); shots.mkdir(parents=True, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
errors = []

async def phone(ctx, name, other, link):
    p = await ctx.new_page()
    p.set_default_timeout(8000)
    p.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
    p.on("console", lambda m: errors.append(f"{name}: {m.text}") if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
    async def engine(raw):
        m = json.loads(raw); r = {"t": "answer", "n": m["n"], "ok": True}
        if m["c"] == "boot":
            r.update(me={"user": name, "name": name, "color": "#5b3df5"}, cloud=True, hasOnline=True, requests=[], sent=[], calls=[], peers=[],
                     contacts=[{"id": other, "user": other, "name": other.title(), "color": "#0f7f8c", "on": True, "near": False, "msgs": []}])
        if m["c"] == "update_check": r["found"] = False
        if m["c"] == "settings": r.update(version="test", battery=True, notify=True)
        if m["c"] == "signal":
            await link[other].evaluate("e=>fromEngine(e)", {"t": "signal", "chat": name, "s": m["s"]})
        await p.evaluate("e=>fromEngine(e)", r)
    await p.expose_function("toEngine", lambda raw: asyncio.ensure_future(engine(raw)) and None)
    await p.add_init_script("window.buzz={postMessage:s=>toEngine(s)}")
    await p.goto(f"http://127.0.0.1:{srv.server_port}/index.html")
    await p.wait_for_function("here==='chats'")
    link[name] = p
    return p

async def state(p): return await p.evaluate("[$('#call').dataset.st,here,!!call.c,$('#call-s').textContent]")

async def main():
    ok = True
    def check(what, good, extra=""):
        nonlocal ok; ok = ok and bool(good); print("PASS" if good else "FAIL", what, extra)
    async with async_playwright() as pw:
        b = await pw.chromium.launch(channel="chrome", args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, permissions=["camera", "microphone"])
        link = {}
        a, c = await phone(ctx, "ann", "ben", link), await phone(ctx, "ben", "ann", link)
        moving = "async()=>{const v=$('#their');for(let i=0;i<60&&!(v.videoWidth&&!v.hidden);i++)await wait(100);return v.videoWidth}"
        bytes_in = "async()=>{let n=0;(await rtc.pc.getStats()).forEach(s=>{if(s.type==='inbound-rtp'&&s.kind==='audio')n=s.bytesReceived});return n}"

        await a.evaluate("startCall(CH.ben,true)")
        await c.wait_for_function("$('#call').dataset.st==='ringing'")
        check("video call rings on the other phone", True); await c.screenshot(path=str(shots / "ringing.png"))
        await c.evaluate("$('#acc').click()")
        for p in (a, c): await p.wait_for_function("$('#call').dataset.st==='on'&&call.t0", timeout=20000)
        check("both connect", True)
        w = await asyncio.gather(a.evaluate(moving), c.evaluate(moving)); check("both see video", all(w), w)
        x = await a.evaluate(bytes_in); await asyncio.sleep(1); y = await a.evaluate(bytes_in); check("sound keeps arriving", y > x > 0, (x, y))
        await a.screenshot(path=str(shots / "video-call.png"))
        await a.evaluate("$('#call [data-c=mute]').click()"); check("mute stops my sound", await a.evaluate("!rtc.st.getAudioTracks()[0].enabled"))
        await a.evaluate("$('#call .ctl .end').click()")
        await c.wait_for_function("here!=='call'"); await a.wait_for_function("here!=='call'")
        check("hanging up ends both and frees the camera", await a.evaluate("!rtc.st&&!rtc.pc") and await c.evaluate("!rtc.st&&!rtc.pc"))

        await asyncio.sleep(1); await c.evaluate("startCall(CH.ann,false)"); await a.wait_for_function("$('#call').dataset.st==='ringing'"); await a.evaluate("$('#acc').click()")
        for p in (a, c): await p.wait_for_function("call.t0", timeout=20000)
        check("voice call connects the other way", await a.evaluate("$('#their').hidden"))
        await c.evaluate("$('#call [data-c=vid]').click()"); check("video can be turned on during a voice call", await a.evaluate(moving))
        await a.evaluate("$('#call .ctl .end').click()"); await c.wait_for_function("here!=='call'")

        await asyncio.sleep(1); await a.evaluate("startCall(CH.ben,false)"); await c.wait_for_function("$('#call').dataset.st==='ringing'"); await c.evaluate("$('#dec').click()")
        await a.wait_for_function("here!=='call'"); check("declining ends the caller's side", await a.evaluate("!call.c"))
        await asyncio.sleep(1); await a.evaluate("startCall(CH.ben,false)"); await c.wait_for_function("$('#call').dataset.st==='ringing'"); await a.evaluate("$('#call .ctl .end').click()")
        await c.wait_for_function("here!=='call'"); check("cancelling stops the ringing", await c.evaluate("!call.c"))
        for p in (a, c): print("state", await state(p))
        await b.close()
    print("page errors:", errors[:5]); print("ALL PASS" if ok and not errors else "PROBLEMS")

try:
    asyncio.run(main())
except Exception as e:
    print("STOPPED", str(e)[:300], "\npage errors:", errors[:6]); sys.exit(1)
