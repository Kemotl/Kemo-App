"""Two copies of the app's real page call each other in Chrome, with a fake camera and microphone. A small stand-in replaces the Android engine.
Run: py -3 check_calls.py <folder for pictures> [screen: only showing the screen]"""
import asyncio, functools, http.server, io, json, socket, sys, threading
from PIL import Image, ImageDraw
from pathlib import Path
from playwright.async_api import async_playwright

assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"
shots = Path(sys.argv[1]); shots.mkdir(parents=True, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
errors = []
logs = []
with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
    probe.connect(("192.0.2.1", 9))
    HOST = probe.getsockname()[0]
tunnels = {}


class Tunnel(asyncio.DatagramProtocol):
    """What Tunnel.kt does on a phone: packets go in here and come out of the other phone's tunnel."""
    def __init__(self, other): self.other, self.callers, self.moved = other, set(), 0
    def connection_made(self, t): self.t = t
    def datagram_received(self, data, addr):
        self.callers.add(addr)
        far = tunnels.get(self.other)
        if far:
            for a in far.callers: far.t.sendto(data, a)
            self.moved += len(data)


async def phone(ctx, name, other, link):
    p = await ctx.new_page()
    p.set_default_timeout(8000)
    p.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
    p.on("console", lambda m: errors.append(f"{name}: {m.text}") if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
    async def engine(raw):
        m = json.loads(raw); r = {"t": "answer", "n": m["n"], "ok": True}
        if m["c"] == "boot":
            r.update(email="a@b.co", me={"user": name, "name": name, "color": "#5b3df5"}, cloud=True, hasOnline=True, requests=[], sent=[], calls=[], peers=[],
                     contacts=[{"id": other, "user": other, "name": other.title(), "color": "#0f7f8c", "on": True, "near": False, "msgs": []}])
        if m["c"] == "update_check": r["found"] = False
        if m["c"] == "specs": r.update(ram=8000, low=False, cores=8, sdk=35, perf=34, hz=60, ghz=2900, saver=False)
        if m["c"] == "sounds": r.update(ring="ring_ripple", note="note_drop", rings=[], notes=[])
        if m["c"] == "call_log": logs.append((name, m["out"], m["missed"], m["secs"] > 0))
        if m["c"] == "tunnel":
            old = tunnels.pop(name, None)
            if old: old.t.close()
            t, tunnels[name] = await asyncio.get_running_loop().create_datagram_endpoint(lambda: Tunnel(other), local_addr=(HOST, 0))
            r.update(host=HOST, port=t.get_extra_info("sockname")[1])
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

def picture(n):
    """What a phone's screen could look like: tall, and different each time."""
    im = Image.new("RGB", (486, 1080), (20, 30, 90)); d = ImageDraw.Draw(im); d.rectangle((0, 0, 485, 90), fill=(230, 60, 60)); d.rectangle((0, 990, 485, 1079), fill=(60, 220, 90)); d.rectangle((20 + n * 30 % 400, 400, 80 + n * 30 % 400, 460), fill=(255, 255, 255)); b = io.BytesIO(); im.save(b, "JPEG"); return b.getvalue()

async def screen(a, c, check, moving):
    n = 0
    async def frame(r):
        nonlocal n; n += 1; await asyncio.sleep(.08); await r.fulfill(body=picture(n), content_type="image/jpeg", headers={"X-N": str(n)})
    await a.route("**/screen/*", frame)
    await a.evaluate("startCall(CH.ben,false)"); await c.wait_for_function("call.c&&$('#call').dataset.st==='ringing'"); await c.evaluate("$('#acc').click()")
    for p in (a, c): await p.wait_for_function("call.t0", timeout=20000)
    await asyncio.sleep(.6); await a.click("#call .castb"); w = await c.evaluate(moving); check("the friend sees my screen in a voice call", w > 0, w); await asyncio.sleep(1.5)
    look = "()=>{const v=$('#their'),q=document.createElement('canvas');q.width=v.videoWidth;q.height=v.videoHeight;const x=q.getContext('2d');x.drawImage(v,0,0);const at=(a,b)=>[...x.getImageData(q.width*a|0,q.height*b|0,1,1).data].slice(0,3);return[at(.5,.03),at(.5,.97),getComputedStyle(v).objectFit,v.videoWidth<v.videoHeight]}"
    r = await c.evaluate(look); check("all of it, from top to bottom, not cut", r[0][0] > 150 and r[1][1] > 150 and r[2] == "contain" and r[3], r); await c.screenshot(path=str(shots / "screen-seen.png")); await a.screenshot(path=str(shots / "screen-shown.png"))
    check("it keeps moving", await c.evaluate("async()=>{const v=$('#their'),t=v.currentTime;await wait(900);return v.currentTime>t}")); await a.evaluate("go('chats')"); await asyncio.sleep(.4); check("I can leave the call screen and still see that it is on", await a.is_visible(".castbar"))
    await a.click(".castbar button"); await asyncio.sleep(.5); check("Stop takes it away", await a.evaluate("!cast.track&&!$('.castbar')") and await c.evaluate("!$('#call').classList.contains('castin')"))
    await a.evaluate("go('call')"); await a.evaluate("$('#call [data-c=vid]').click()"); await c.wait_for_function("!$('#vt').hidden"); await asyncio.sleep(1); check("the camera works after it", await c.evaluate("async()=>{const v=$('#their'),t=v.currentTime;await wait(900);return v.currentTime>t&&v.videoWidth>v.videoHeight}"))
    await a.click("#call .castb"); await asyncio.sleep(1.8); check("from a video call too", await c.evaluate("$('#their').videoWidth<$('#their').videoHeight")); await a.evaluate("$('#call .ctl .end').click()"); await c.wait_for_function("here!=='call'"); check("the end of the call ends it", await a.evaluate("!cast.track&&!$('.castbar')"))

async def main():
    ok = True
    def check(what, good, extra=""):
        nonlocal ok; ok = ok and bool(good); print("PASS" if good else "FAIL", what, extra)
    async with async_playwright() as pw:
        b = await pw.chromium.launch(channel="chrome", args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
        ctx = await b.new_context(viewport={"width": 390, "height": 844}, permissions=["camera", "microphone"])
        link = {}
        a, c = await phone(ctx, "ann", "ben", link), await phone(ctx, "ben", "ann", link)
        moving = "async()=>{const v=$('#their');for(let i=0;i<60&&!(v.videoWidth&&!$('#vt').hidden);i++)await wait(100);return v.videoWidth}"
        bytes_in = "async()=>{let n=0;(await rtc.pc.getStats()).forEach(s=>{if(s.type==='inbound-rtp'&&s.kind==='audio')n=s.bytesReceived});return n}"

        if sys.argv[2:] == ["screen"]:
            await screen(a, c, check, moving); await b.close(); print("page errors:", errors[:5]); print("ALL PASS" if ok and not errors else "PROBLEMS"); return
        await a.evaluate("startCall(CH.ben,true)"); await asyncio.sleep(1.2); await a.screenshot(path=str(shots / "calling.png"))
        await c.wait_for_function("call.c&&here==='call'&&$('#call').dataset.st==='ringing'")
        check("video call rings on the other phone", True); await c.screenshot(path=str(shots / "ringing.png"))
        await c.evaluate("$('#acc').click()")
        for p in (a, c): await p.wait_for_function("$('#call').dataset.st==='on'&&call.t0", timeout=20000)
        check("both connect", True)
        w = await asyncio.gather(a.evaluate(moving), c.evaluate(moving)); check("both see video", all(w), w)
        x = await a.evaluate(bytes_in); await asyncio.sleep(1); y = await a.evaluate(bytes_in); check("sound keeps arriving", y > x > 0, (x, y))
        await a.screenshot(path=str(shots / "video-call.png"))
        box = await a.locator("#vm").bounding_box(); await a.mouse.move(box["x"] + 50, box["y"] + 60); await a.mouse.down(); await a.mouse.move(60, 260, steps=8); await a.mouse.up(); await asyncio.sleep(.8)
        moved = await a.locator("#vm").bounding_box(); check("my camera can be dragged to another corner", moved["x"] < 40 and moved["y"] < 200, moved)
        await a.mouse.click(60, 200); await asyncio.sleep(.3); check("tapping it swaps the two pictures", await a.evaluate("$('#vm').classList.contains('full')")); await a.screenshot(path=str(shots / "swapped.png"))
        old = await a.evaluate("rtc.st.getVideoTracks()[0].id"); await a.evaluate("rtc.flip()"); await asyncio.sleep(1)
        check("flipping keeps the video running", await a.evaluate("rtc.st.getVideoTracks()[0].id") != old and await c.evaluate("async()=>{const v=$('#their'),t=v.currentTime;await wait(700);return v.currentTime>t}"))
        await a.evaluate("$('#call [data-c=mute]').click()"); check("mute stops my sound", await a.evaluate("!rtc.st.getAudioTracks()[0].enabled"))
        await a.evaluate("$('#call .ctl .end').click()")
        await c.wait_for_function("here!=='call'"); await a.wait_for_function("here!=='call'")
        check("hanging up ends both and frees the camera", await a.evaluate("!rtc.st&&!rtc.pc") and await c.evaluate("!rtc.st&&!rtc.pc"))

        await asyncio.sleep(1); await c.evaluate("startCall(CH.ann,false)"); await a.wait_for_function("call.c&&here==='call'&&$('#call').dataset.st==='ringing'"); await a.evaluate("$('#acc').click()")
        for p in (a, c): await p.wait_for_function("call.t0", timeout=20000)
        check("voice call connects the other way", await a.evaluate("$('#vt').hidden"))
        await c.evaluate("$('#call [data-c=vid]').click()"); check("video can be turned on during a voice call", await a.evaluate(moving))
        await a.evaluate("$('#call .ctl .end').click()"); await c.wait_for_function("here!=='call'")

        await asyncio.sleep(1); await a.evaluate("startCall(CH.ben,false)"); await c.wait_for_function("call.c&&here==='call'&&$('#call').dataset.st==='ringing'"); await c.evaluate("$('#dec').click()")
        await a.wait_for_function("here!=='call'"); check("declining ends the caller's side", await a.evaluate("!call.c"))
        await asyncio.sleep(1); await a.evaluate("startCall(CH.ben,false)"); await c.wait_for_function("call.c&&here==='call'&&$('#call').dataset.st==='ringing'"); await a.evaluate("$('#call .ctl .end').click()")
        await c.wait_for_function("here!=='call'"); check("cancelling stops the ringing", await c.evaluate("!call.c"))
        # two phones on different networks: neither can reach the other's address
        for p in (a, c): await p.evaluate("""()=>{const plain=rtc.send;rtc.send=function(chat,s){if(s.k==='ice')return;if(s.sdp)s={...s,sdp:s.sdp.split('\\r\\n').filter(l=>!l.startsWith('a=candidate')).join('\\r\\n')};plain.call(this,chat,s)}}""")
        await asyncio.sleep(1); await a.evaluate("startCall(CH.ben,true)"); await c.wait_for_function("call.c&&here==='call'&&$('#call').dataset.st==='ringing'"); await c.evaluate("$('#acc').click()")
        for p in (a, c): await p.wait_for_function("call.t0", timeout=20000)
        w = await asyncio.gather(a.evaluate(moving), c.evaluate(moving)); check("call works between networks that cannot reach each other", all(w), w)
        await asyncio.sleep(3.5); x = await a.evaluate(bytes_in); check("sound arrives through the server", x > 0, (x, tunnels["ann"].moved, tunnels["ben"].moved))
        check("the app notices the longer road and saves data", await a.evaluate("rtc.relayed===true"))
        await a.evaluate("$('#call .ctl .end').click()"); await c.wait_for_function("here!=='call'"); await asyncio.sleep(.5)
        check("every call is written into both chats", logs == [("ann", True, False, True), ("ben", False, False, True), ("ann", True, False, True), ("ben", False, False, True)] or len(logs) == 10, len(logs))
        check("only the cancelled call counts as missed", [l for l in logs if l[2]] == [("ben", False, True, False)], [l for l in logs if l[2]])
        await b.close()
    print("page errors:", errors[:5]); print("ALL PASS" if ok and not errors else "PROBLEMS")

try:
    asyncio.run(main())
except Exception as e:
    print("STOPPED", str(e)[:300], "\npage errors:", errors[:6]); sys.exit(1)
