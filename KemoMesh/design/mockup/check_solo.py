"""Every game and every way to play it, alone, played fast from start to end on a strong and a weak phone.
Run: py -3 check_solo.py <high|low> [only these, like kart,maze]. Prints what each game costs to draw."""
import asyncio, functools, http.server, json, sys, threading
from pathlib import Path
from playwright.async_api import async_playwright

assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"
GFX, only = sys.argv[1], sys.argv[2].split(",") if len(sys.argv) > 2 else None

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
# how a careful player plays each game, run before every step; seconds to play; whether the end must come
FLY = "const q=g.gates.find(q=>q.g.position.x>-1.3);if(!g.go||g.me.y<(q?(q.now??q.mid):0)-.5&&g.me.v<1)g.flap(g.me)"
CASES = [*[("strike", {"mode": m, "map": p}, 40, "", False) for m, p in (("ffa", "neon"), ("teams", "desert"), ("zombies", "ice"), ("guns", "neon"))],
    *[("kart", {"map": m}, 200, "if(g.me.prog>0||g.t>0){const w=g.P0[(g.me.at+9)%g.N],e=angle(Math.atan2(g.me.x-w.x,g.me.z-w.z)-g.me.a);dispatchEvent(new KeyboardEvent(e>.12?'keydown':'keyup',{code:'KeyA'}));dispatchEvent(new KeyboardEvent(e<-.12?'keydown':'keyup',{code:'KeyD'}))}", True) for m in ("beach", "city", "snow")],
    ("fly", {"mode": "tap", "map": "canyon"}, 60, FLY, False), ("fly", {"mode": "race", "map": "city"}, 40, FLY + ";if(i>900)g.me.y=-20", True), ("fly", {"mode": "hold", "map": "ice"}, 12, "if(!i)dispatchEvent(new KeyboardEvent('keydown',{code:'Space'}))", True),
    ("maze", {"mode": "hunt", "map": "top"}, 30, "g.me.safe=9;if(i%200===50){const k=g.items.find(q=>q.k==='key'&&!q.off)||g.items.find(q=>q.k==='exit');g.me.x=k.x;g.me.z=k.z;for(const f of[...g.foes])if(f.k==='boss')f.hp=1,f.x=g.me.x,f.z=g.me.z-1}if(i%30===0){g.me.yaw=0;g.hit()}", False),
    ("maze", {"mode": "escape", "map": "top"}, 60, "g.me.safe=9;if(i%100===50){const k=g.items.find(q=>q.k==='key'&&!q.off)||g.items.find(q=>q.k==='exit');g.me.x=k.x;g.me.z=k.z}", True),
    ("maze", {"mode": "orbs", "map": "top"}, 60, "g.me.safe=9;if(i%3===0){const k=g.items.find(q=>q.k==='orb'&&!q.off);if(k){g.me.x=k.x;g.me.z=k.z}}", False),
    ("maze", {"mode": "hunt", "map": "first"}, 90, "if(i===120)g.foes.forEach(f=>{f.x=g.me.x;f.z=g.me.z+.5})", True), ("maze", {"mode": "race", "map": "first"}, 30, "if(i===300)[g.me.x,g.me.z]=g.pos(...g.M.exit)", True),
    ("penalty", {}, 90, "if(g.phase==='aim'){if(g.mine())g.shootAt((i%3-1)*3,1);else g.diveAt((i%3-1)*2.5,1)}", True),
    ("tower", {}, 40, "if(i%20===0&&g.cur){g.cur[g.cur.ax]=i>1500?50:g.top[g.cur.ax]+(i%60?0:.1);g.drop()}", True),
    ("snakes", {}, 200, "", True), ("ludo", {}, 1500, "if(g.turn===0){if(g.phase==='roll')g.throwDice();if(g.phase==='pick'&&g.moves.length)g.go2(g.moves[0])}", True),
    ("tanks", {}, 200, "", True), ("hockey", {}, 400, "g.m[0].x+=(g.puck.x+Math.sin(i/40)*16-g.m[0].x)*.2;g.m[0].y=g.puck.y>330?g.puck.y+18:560", True), ("slash", {}, 60, "", True)]
errors, bad = [], []

async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(channel="chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        p = await br.new_page(viewport={"width": 240, "height": 480})
        p.on("pageerror", lambda e: errors.append(str(e))); p.on("console", lambda m: errors.append(m.text) if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
        async def engine(raw):
            m = json.loads(raw); r = {"t": "answer", "n": m["n"], "ok": True}
            if m["c"] == "boot": r.update(email="a@b.co", me={"user": "kemo", "name": "Kemo", "color": "#5b3df5"}, cloud=True, hasOnline=True, requests=[], sent=[], calls=[], peers=[], contacts=[])
            if m["c"] == "specs": r.update(ram=8000, low=False, cores=8, sdk=35, perf=34, hz=60, ghz=2900, saver=False)
            if m["c"] == "sounds": r.update(ring="ring_ripple", note="note_drop", rings=[], notes=[])
            if m["c"] == "settings": r.update(version="test", battery=True, notify=True)
            if m["c"] == "stories": r["list"] = []
            if not p.is_closed(): await p.evaluate("e=>fromEngine(e)", r)
        await p.expose_function("toEngine", lambda raw: asyncio.ensure_future(engine(raw)) and None)
        await p.add_init_script("window.buzz={postMessage:s=>toEngine(s)};localStorage.setItem('asked','1');localStorage.setItem('gamequiet','true')")
        await p.goto(f"http://127.0.0.1:{srv.server_port}/index.html"); await p.wait_for_function("here==='chats'")
        for k, o, secs, play, ends in CASES:
            if only and k not in only: continue
            n = len(errors); await p.evaluate("g=>document.documentElement.dataset.gfx=g", GFX)
            await p.evaluate("async([k,o])=>{$('#game3')?.close();await startGame(k,{level:'normal',seed:7,players:[{n:'Kemo',c:'#5b3df5',me:1}],bots:botsFor(k,o),...o})}", [k, o])
            r = await p.evaluate("""([k,secs,play])=>{const d=$('#game3');if(!d?.run)return{err:'did not start'};const g=d[k],f=new Function('g','i',play);let i=0,draw=0;const until=performance.now()+25000;for(;i<secs*60&&performance.now()<until;i++){f(g,i);d.run.step(1/60,false);if(i%600===0){d.run.draw(1/60);draw=Math.max(draw,d.gl?.info.render.calls||0)}}
              const bad=(g.all||[]).some(p=>['x','y','z','hp'].some(q=>typeof p[q]==='number'&&!isFinite(p[q])));const why={keys:g.me?.keys,up:g.me?.up,fin:g.me?.fin,sc:g.sc&&[...g.sc],puck:g.puck&&[g.puck.x,g.puck.y,g.puck.vx,g.puck.vy].map(Math.round),off:g.items?.map(q=>q.k+(q.off?'-':'+')).join(' ').slice(0,90)};return{why,secs:Math.round(i/60),draw,tris:d.gl?.info.render.triangles||0,nan:bad}}""", [k, secs, play])
            if ends:
                try: await p.wait_for_function("!$('.g3end')?.hidden", timeout=6000); r["end"] = await p.inner_text(".g3end h2")
                except Exception: r["end"] = None
            ok = not r.get("err") and not r.get("nan") and len(errors) == n and (not ends or r.get("end")) and r.get("draw", 0) < (260 if GFX == "low" else 420)
            if ok: r.pop("why", None)
            print("PASS" if ok else "FAIL", k, *o.values(), r, errors[n:][:2], flush=True)
            if not ok: bad.append(k)
        await br.close()
    sys.exit(1 if bad else 0)
asyncio.run(main())
