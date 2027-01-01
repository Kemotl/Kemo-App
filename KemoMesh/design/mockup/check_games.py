"""Two copies of the app's real page play the live games against each other, directly and through the chat server's road.
Run: py -3 check_games.py <folder for pictures>"""
import asyncio, functools, http.server, json, socket, sys, threading
from pathlib import Path
from playwright.async_api import async_playwright

assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"
shots = Path(sys.argv[1]); shots.mkdir(parents=True, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
    probe.connect(("192.0.2.1", 9)); HOST = probe.getsockname()[0]
tunnels, errors, results = {}, [], []

class Tunnel(asyncio.DatagramProtocol):
    def __init__(self, other): self.other, self.callers, self.moved = other, set(), 0
    def connection_made(self, t): self.t = t
    def datagram_received(self, data, addr):
        self.callers.add(addr); far = tunnels.get(self.other)
        if far:
            for a in far.callers: far.t.sendto(data, a)
            self.moved += len(data)

async def phone(ctx, name, other, link):
    p = await ctx.new_page(); p.set_default_timeout(15000)
    p.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
    p.on("console", lambda m: errors.append(f"{name}: {m.text}") if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
    async def engine(raw):
        m = json.loads(raw); r = {"t": "answer", "n": m["n"], "ok": True}; c = m["c"]
        if c == "boot": r.update(email="a@b.co", me={"user": name, "name": name.title(), "color": "#5b3df5"}, cloud=True, hasOnline=True, requests=[], sent=[], calls=[], peers=[], contacts=[{"id": other, "user": other, "name": other.title(), "color": "#0f7f8c", "on": True, "near": False, "msgs": []}])
        if c == "update_check": r["found"] = False
        if c == "specs": r.update(ram=2800, low=False, cores=8, sdk=29, perf=0, hz=60, ghz=1800, saver=False)
        if c == "sounds": r.update(ring="ring_ripple", note="note_drop", rings=[], notes=[])
        if c == "settings": r.update(version="test", battery=True, notify=True)
        if c == "stories": r["list"] = []
        if c == "tunnel":
            old = tunnels.pop(name, None)
            if old: old.t.close()
            t, tunnels[name] = await asyncio.get_running_loop().create_datagram_endpoint(lambda: Tunnel(other), local_addr=(HOST, 0))
            r.update(host=HOST, port=t.get_extra_info("sockname")[1])
        if c == "signal": await link[other].evaluate("e=>fromEngine(e)", {"t": "signal", "chat": name, "s": m["s"]})
        await p.evaluate("e=>fromEngine(e)", r)
    await p.expose_function("toEngine", lambda raw: asyncio.ensure_future(engine(raw)) and None)
    await p.add_init_script("window.buzz={postMessage:s=>toEngine(s)};localStorage.setItem('asked','1');localStorage.setItem('gamequiet','true');localStorage.setItem('fillbots','false')")
    await p.goto(f"http://127.0.0.1:{srv.server_port}/index.html"); await p.wait_for_function("here==='chats'"); link[name] = p; return p

def check(what, good, extra=""): results.append(bool(good)); print("PASS" if good else "FAIL", what, extra)

async def begin(a, b, game):
    await a.evaluate(f"hostGame('{game}')"); await a.click("[data-ask=ben]"); await b.wait_for_selector("#pj"); await b.click("#pj")
    await a.wait_for_function("!$('#ls')?.disabled"); await a.click("#ls")
    await asyncio.gather(a.wait_for_function(f"$('#game3')?.{game}"), b.wait_for_function(f"$('#game3')?.{game}"))

async def leave(a, b):
    await a.evaluate("$('#game3').close()"); await b.wait_for_function("!$('#game3')&&!party.role")

async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(channel="chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await br.new_context(viewport={"width": 480, "height": 240}); link = {}
        a, b = await phone(ctx, "ann", "ben", link), await phone(ctx, "ben", "ann", link)

        await begin(a, b, "strike"); check("the shooter starts on both phones", True)
        check("both have the same yard", await a.evaluate("JSON.stringify($('#game3').strike.map.b)") == await b.evaluate("JSON.stringify($('#game3').strike.map.b)"))
        await b.evaluate("(()=>{const s=$('#game3').strike;s.me.x=3.5;s.me.z=5;s.me.yaw=1})()")
        await a.wait_for_function("(p=>Math.hypot(p.x-3.5,p.z-5)<1)($('#game3').strike.all[1])"); check("the host sees the guest move", True)
        await a.evaluate("(()=>{const s=$('#game3').strike;s.all.forEach(p=>p.safe=0);s.me.x=3.5;s.me.z=10;s.me.hp=100})()")
        await b.evaluate("(()=>{const s=$('#game3').strike;s.all.forEach(p=>p.safe=0)})()")
        await b.wait_for_function("(p=>Math.hypot(p.x-3.5,p.z-10)<.8)($('#game3').strike.all[0])")
        await b.evaluate("(()=>{const s=$('#game3').strike;s.me.yaw=Math.PI;s.me.pitch=-.05})()") # aims at the host; automatic fire does the rest
        await a.wait_for_function("$('#game3').strike.me.hp<100"); check("the guest's shots hurt the host", True, await a.evaluate("$('#game3').strike.me.hp"))
        await b.screenshot(path=str(shots / "strike-guest.png"))
        await a.wait_for_function("$('#game3').strike.me.d>0", timeout=25000); await b.wait_for_function("$('#game3').strike.me.k>0"); check("a win over the host counts on both phones", True)
        await a.evaluate("(()=>{const s=$('#game3').strike;s.all[1].k=99;s.me.dead=0;s.me.safe=0;s.hurt(s.me,s.all[1],500)})()")
        await b.wait_for_function("!$('.g3end').hidden"); check("the end shows on both", "won" in await a.inner_text(".g3end h2") + await b.inner_text(".g3end h2"))
        await a.click("[data-again]"); await b.wait_for_function("$('.g3end')?.hidden&&$('#game3')?.strike"); check("the host starts another round for both", True)
        await leave(a, b); check("leaving ends it for the guest too", True)

        await begin(a, b, "tanks")
        x = await a.evaluate("$('#game3').tanks.all[1].x"); await b.keyboard.down("KeyA"); await asyncio.sleep(1); await b.keyboard.up("KeyA")
        check("the guest drives a tank on the host", abs(await a.evaluate("$('#game3').tanks.all[1].x") - x) > 8)
        await b.keyboard.press("Space"); await b.wait_for_function("$('#game3').tanks.shells.length>0"); check("the guest's shell flies on both", True)
        await leave(a, b)

        # no direct road: only the packets the app carries through the chat server get through
        only = "const o=RTCPeerConnection.prototype.addIceCandidate;RTCPeerConnection.prototype.addIceCandidate=function(c){return/^candidate:9 /.test(c.candidate)?o.call(this,c):Promise.resolve()};0"
        await a.evaluate(only); await b.evaluate(only); await begin(a, b, "hockey")
        await a.evaluate("(()=>{const h=$('#game3').hockey;h.puck.x=180;h.puck.y=12;h.puck.vy=-600})()"); await b.wait_for_function("$('#game3').hockey.sc[0]===1")
        check("a goal counts on both, through the chat server", True, f"{tunnels['ann'].moved} bytes"); await b.screenshot(path=str(shots / "hockey-guest.png"))
        check("the packets really took that road", tunnels["ann"].moved > 2000)
        await leave(a, b); await br.close()
    check("no errors", not errors, errors[:5]); sys.exit(0 if all(results) else 1)
asyncio.run(main())
