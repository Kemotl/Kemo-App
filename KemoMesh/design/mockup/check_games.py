"""Two copies of the app's real page play the live games against each other, directly and through the chat server's road.
Run: py -3 check_games.py <folder for pictures> <part: fight, move, board or together>"""
import asyncio, functools, http.server, json, socket, sys, threading
from pathlib import Path
from playwright.async_api import async_playwright

assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"
PART = sys.argv[2]; shots = Path(sys.argv[1]); shots.mkdir(parents=True, exist_ok=True)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
    probe.connect(("192.0.2.1", 9)); HOST = probe.getsockname()[0]
tunnels, errors, results = {}, [], []
weeks = {"ann": [{"g": "tower", "chat": "ben", "n": 3}], "ben": []}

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
        if c == "scores": r["list"] = weeks[name]
        if c == "score":
            old = next((x for x in weeks[name] if x["g"] == m["g"] and x.get("me")), None); n = (old["n"] if old else 0) + 1 if m.get("win") else m["top"]
            if not old: weeks[name].append({"g": m["g"], "me": True, "n": n})
            else: old["n"] = max(n, old["n"])
        if c == "send": asyncio.ensure_future(link[other].evaluate("e=>fromEngine(e)", {"t": "msg", "chat": name, "msg": {"id": m["id"], "me": False, "k": "text", "text": m["text"], "play": m.get("play"), "at": 1798000000000, "st": 3}}))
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

async def fight(a, b):
    await begin(a, b, "strike"); check("the shooter starts on both phones", True)
    check("both have the same yard", await a.evaluate("JSON.stringify($('#game3').strike.map)") == await b.evaluate("JSON.stringify($('#game3').strike.map)"))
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
    await leave(a, b)

async def move(a, b):
    await begin(a, b, "kart"); check("both race on the same road", await a.evaluate("JSON.stringify($('#game3').kart.P0[99])") == await b.evaluate("JSON.stringify($('#game3').kart.P0[99])"))
    await asyncio.gather(*(p.evaluate("(()=>{$('#game3').kart.t=-.05})()") for p in (a, b)))
    await b.wait_for_function("$('#game3').kart.me.v>8"); await a.wait_for_function("(p=>p.tx!==undefined&&p.prog>1)($('#game3').kart.all[1])"); check("the host sees the guest drive", True)
    await a.evaluate("(()=>{const k=$('#game3').kart;k.all[1].item='oil'})()"); await b.evaluate("(()=>{const k=$('#game3').kart;k.me.item='oil';k.use(k.me)})()")
    await a.wait_for_function("$('#game3').kart.all[1].item===null"); check("the guest drops oil on the host's road", True)
    await asyncio.gather(*(p.evaluate("(()=>{const k=$('#game3').kart;k.all.forEach(p=>{p.prog=k.N*3-2;p.lap=2;p.at=k.N-2;p.x=p.tx=k.P0[k.N-2].x+p.i*2;p.z=p.tz=k.P0[k.N-2].z})})()") for p in (a, b)))
    await asyncio.gather(*(p.wait_for_function("!$('.g3end').hidden") for p in (a, b))); check("the race ends on both, with the same winner", sorted([await a.inner_text(".g3end h2"), await b.inner_text(".g3end h2")])[1] == "You won!"); await b.screenshot(path=str(shots / "kart-end.png")); await leave(a, b)

    await begin(a, b, "fly"); await asyncio.gather(*(p.evaluate("(()=>{const f=$('#game3').fly;f.flap(f.me);window.keepUp=setInterval(()=>{const f=$('#game3')?.fly;if(!f)return clearInterval(keepUp);if(f.me.y<0)f.flap(f.me)},30)})()") for p in (a, b)))
    await a.wait_for_function("$('#game3').fly.all[1].ty!==undefined"); check("the flyers see each other", True)
    await b.evaluate("clearInterval(keepUp)"); await a.wait_for_function("!$('#game3').fly.all[1].up"); check("a crash shows on the other phone", True)
    await a.evaluate("clearInterval(keepUp)"); await asyncio.gather(*(p.wait_for_function("!$('.g3end').hidden") for p in (a, b))); check("the flight ends on both", True); await leave(a, b)

    await begin(a, b, "tower"); await b.evaluate("(()=>{const g=$('#game3').tower;for(let i=0;i<4;i++){g.cur[g.cur.ax]=g.top[g.cur.ax];g.drop()}})()"); await a.wait_for_function("$('#game3').tower.all[1].s===4"); check("the host counts the guest's floors", True)
    await asyncio.gather(*(p.evaluate("(()=>{const g=$('#game3').tower;g.cur[g.cur.ax]=50;g.drop()})()") for p in (a, b))); await asyncio.gather(*(p.wait_for_function("!$('.g3end').hidden") for p in (a, b))); check("the tallest tower wins on both", await b.inner_text(".g3end h2") == "You won!"); await leave(a, b)

async def board(a, b):
    await begin(a, b, "maze"); check("both are in the same maze", await a.evaluate("$('#game3').maze.M.open.join('')") == await b.evaluate("$('#game3').maze.M.open.join('')"))
    await a.evaluate("(()=>{const g=$('#game3').maze;g.all.forEach(p=>p.safe=999)})()"); n = await a.evaluate("$('#game3').maze.foes.length")
    await a.evaluate("(()=>{const g=$('#game3').maze,f=g.foes[0];f.v=0;f.hp=1;window.hold=setInterval(()=>{const g=$('#game3')?.maze,p=g?.all[1];if(!g||g.foes[0]!==f)return clearInterval(hold);f.x=p.x;f.z=p.z-1;p.yaw=0},16)})()"); await asyncio.sleep(.4); await b.evaluate("(()=>{const g=$('#game3').maze;g.me.yaw=0;g.hit()})()")
    await b.wait_for_function(f"$('#game3').maze.foes.length==={n - 1}"); check("the guest's sword ends a monster on both", True)
    await a.evaluate("(()=>{const g=$('#game3').maze,k=g.items.find(i=>i.k==='key');g.me.x=k.x;g.me.z=k.z})()"); await b.wait_for_function("$('#game3').maze.me.keys===1"); check("a key opens the gate for both", True)
    await a.evaluate("(()=>{const g=$('#game3').maze,k=g.items.find(i=>i.k==='exit');g.me.x=k.x;g.me.z=k.z})()"); await b.wait_for_function("$('#game3').maze.floor===2"); check("the next floor is the same for both", await a.evaluate("$('#game3').maze.M.open.join('')") == await b.evaluate("$('#game3').maze.M.open.join('')")); await b.screenshot(path=str(shots / "maze-guest.png")); await leave(a, b)

    await begin(a, b, "penalty"); await b.evaluate("$('#game3').penalty.diveAt(-3,1)"); await a.evaluate("$('#game3').penalty.shootAt(3,1)")
    await asyncio.gather(*(p.wait_for_function("$('#game3').penalty.all[0].goals===1") for p in (a, b))); check("a goal counts on both", True)
    await asyncio.gather(*(p.wait_for_function("$('#game3').penalty.phase==='aim'") for p in (a, b))); await a.evaluate("$('#game3').penalty.diveAt(2,1)"); await b.evaluate("$('#game3').penalty.shootAt(2,1)")
    await asyncio.gather(*(p.wait_for_function("$('#game3').penalty.all[1].log.length===1&&!$('#game3').penalty.all[1].goals") for p in (a, b))); check("a save counts on both", True); await leave(a, b)

    await begin(a, b, "snakes"); x = await a.evaluate("$('#game3').snakes.all[1].len"); await a.evaluate("(()=>{const g=$('#game3').snakes,p=g.all[1];for(let i=0;i<40;i++)g.food.push({id:-i,x:p.x+Math.cos(p.a)*i*6,y:p.y+Math.sin(p.a)*i*6,v:2,c:'#ffffff'})})()")
    await b.wait_for_function(f"$('#game3').snakes.me.len>{x + 8}"); check("the guest's snake grows on both", True)
    await a.evaluate("(()=>{const g=$('#game3').snakes;g.all[1].x=1499;g.all[1].safe=0})()"); await b.wait_for_function("$('#game3').snakes.me.dead>0"); await b.wait_for_function("!$('#game3').snakes.me.dead"); check("a crash, then a new start", True); await leave(a, b)

    await begin(a, b, "ludo"); await a.evaluate("$('#game3').ludo.all.forEach(p=>p.t=[40,-1,-1,-1])"); await b.evaluate("$('#game3').ludo.all.forEach(p=>p.t=[40,-1,-1,-1])")
    for who in range(12): # both take their turns; the boards must stay the same
        await asyncio.sleep(.9); await a.evaluate("(()=>{const g=$('#game3').ludo;if(g.turn===0){g.throwDice();if(g.moves[0]!==undefined)g.go2(g.moves[0])}})()"); await b.evaluate("(()=>{const g=$('#game3').ludo;if(g.turn===1){if(g.phase==='roll')pSend({t:'roll'});if(g.phase==='pick')pSend({t:'choose',i:g.moves[0]})}})()")
    same = "JSON.stringify($('#game3').ludo.all.map(p=>p.t))"
    for _ in range(20):
        x, y = await asyncio.gather(a.evaluate(same), b.evaluate(same))
        if x == y and await a.evaluate("$('#game3').ludo.phase") == "roll": break
        await asyncio.sleep(.25)
    check("the two Ludo boards stay the same", x == y and "40" not in x.split("],[")[1], x + " " + y); await b.screenshot(path=str(shots / "ludo-guest.png")); await leave(a, b)

LOUD = """async()=>{const a=party.peers.values().next().value?.ear;if(!a?.srcObject)return -1;const c=new AudioContext(),n=c.createAnalyser();c.createMediaStreamSource(a.srcObject).connect(n);const b=new Float32Array(n.fftSize);let top=0;for(let i=0;i<25;i++){await wait(100);n.getFloatTimeDomainData(b);top=Math.max(top,...b)}c.close();return top}"""
async def together(a, b):
    # a game button inside the chat; the friend did not see the first call and joins from the message
    await a.evaluate("openChat('ben')"); await a.wait_for_timeout(500); await a.click("#attb"); await a.wait_for_timeout(900); await a.screenshot(path=str(shots / "attach.png")); await a.click("#att button:nth-of-type(5)"); await a.wait_for_selector(".pgrid [data-k=tower]"); await a.wait_for_timeout(400); await a.screenshot(path=str(shots / "play-sheet.png")); await a.click(".pgrid [data-k=tower]")
    await b.evaluate("openChat('ann')"); await b.wait_for_selector("#pj"); await b.click("#pn"); await b.wait_for_selector(".joinb"); await b.wait_for_timeout(600); await b.screenshot(path=str(shots / "invite.png")); await b.click(".joinb")
    await a.wait_for_function("$('#ls')&&!$('#ls').disabled"); check("a friend joins from the message", True)
    # talking: off at the start, then each hears the other, in the room and in the game
    check("nobody is heard before they turn it on", await b.evaluate(LOUD) < .01); await a.click("#lobby [data-mic]"); await b.wait_for_function("party.peers.get('ann').mic"); v = await b.evaluate(LOUD); check("the friend hears the host", v > .02, v)
    await a.click("#ls"); await asyncio.gather(*(p.wait_for_function("$('#game3')?.tower") for p in (a, b))); await b.click("#game3 [data-mic]"); await a.wait_for_function("party.peers.get('ben').mic"); v = await a.evaluate(LOUD); check("the host hears the friend while playing", v > .02, v)
    await b.click("#game3 [data-mic]"); await asyncio.sleep(.5); v = await a.evaluate(LOUD); check("and no longer after turning it off", v < .01, v)
    await a.evaluate("(()=>{const g=$('#game3').tower;for(let i=0;i<5;i++){g.cur[g.cur.ax]=g.top[g.cur.ax];g.drop()}})()"); await asyncio.gather(*(p.evaluate("(()=>{const g=$('#game3').tower;g.cur[g.cur.ax]=50;g.drop()})()") for p in (a, b)))
    await a.wait_for_selector(".g3end .wk"); check("the end shows this week's best among friends", "You 5" in await a.inner_text(".wk") and "Ben" in await a.inner_text(".wk"), await a.inner_text(".wk")); await a.screenshot(path=str(shots / "week-end.png")); await leave(a, b)
    check("the microphone is off after the game", await a.evaluate("!talk.on&&!talk.st"))
    await b.wait_for_timeout(300); await b.click(".joinb"); await b.wait_for_function("!$('#lobby')&&!party.role"); check("an old invitation says the game is over", True)
    await a.evaluate("go('games')"); await a.wait_for_timeout(1500); await a.screenshot(path=str(shots / "games-tab.png")); await a.click(".wkb"); await a.click("[data-g=tower]"); await a.wait_for_selector("#wkl .found"); await a.wait_for_timeout(1300); await a.screenshot(path=str(shots / "week.png"))

async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(channel="chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"])
        ctx = await br.new_context(viewport={"width": 360, "height": 740} if PART == "together" else {"width": 480, "height": 240}, permissions=["microphone"]); link = {}
        a, b = await phone(ctx, "ann", "ben", link), await phone(ctx, "ben", "ann", link)

        await {'fight': fight, 'move': move, 'board': board, 'together': together}[PART](a, b); await br.close()
    check("no errors", not errors, errors[:5]); sys.exit(0 if all(results) else 1)
asyncio.run(main())
