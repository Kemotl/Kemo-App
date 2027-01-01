"""Plays games the way a thumb does: real touches on the real screens. Guards the faults players reported.
Run: py -3 check_fixes.py <touch|rules|speed>"""
import asyncio, functools, http.server, json, sys, threading, time
from pathlib import Path
from playwright.async_api import async_playwright
assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
PART = sys.argv[1] if len(sys.argv) > 1 else "touch rules speed"
async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(channel="chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        ctx = await br.new_context(viewport={"width": 300, "height": 620}, has_touch=True, is_mobile=True)
        p = await ctx.new_page(); errs = []
        p.on("pageerror", lambda e: errs.append("E "+str(e))); p.on("console", lambda m: errs.append(m.type+" "+m.text[:200]) if m.type in("error","warning") else None)
        async def engine(raw):
            m = json.loads(raw); r = {"t": "answer", "n": m["n"], "ok": True}
            if m["c"] == "boot": r.update(email="a@b.co", me={"user": "kemo", "name": "Kemo", "color": "#5b3df5"}, cloud=True, hasOnline=True, requests=[], sent=[], calls=[], peers=[], contacts=[])
            if m["c"] == "specs": r.update(ram=7600, low=False, cores=8, sdk=29, perf=0, hz=60, ghz=2270, saver=False)
            if m["c"] == "sounds": r.update(ring="ring_ripple", note="note_drop", rings=[], notes=[])
            if m["c"] == "settings": r.update(version="test", battery=True, notify=True)
            if m["c"] == "stories": r["list"] = []
            await p.evaluate("e=>fromEngine(e)", r)
        await p.expose_function("toEngine", lambda raw: asyncio.ensure_future(engine(raw)) and None)
        await p.add_init_script("window.buzz={postMessage:s=>toEngine(s)};localStorage.setItem('asked','1');localStorage.setItem('gamequiet','true')")
        await p.goto(f"http://127.0.0.1:{srv.server_port}/index.html"); await p.wait_for_function("here==='chats'")
        async def play(k):
            await p.evaluate("$('#game3')?.close();go('games')"); await p.wait_for_timeout(500)
            await p.tap(f"[data-solo={k}]"); await p.wait_for_timeout(500); await p.tap("#gs")
            await p.wait_for_function(f"$('#game3')?.{k}", timeout=25000); await p.wait_for_timeout(400)
        bad = []
        def ok(what, good, extra=""):
            print("PASS" if good else "FAIL", what, extra, flush=True); good or bad.append(what)
        async def swipe(x0, y0, x1, y1):
            await p.mouse.move(x0, y0); await p.mouse.down()
            for i in range(1, 7): await p.mouse.move(x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * i / 6); await p.wait_for_timeout(12)
            await p.mouse.up()
        if "touch" in PART:
            for k in ("fly", "tower", "maze", "penalty", "snakes", "ludo", "tanks", "hockey", "slash", "kart", "strike"):
                await play(k); ok(f"{k}: the thumb reaches the game", await p.evaluate("!!document.elementFromPoint(150,330).closest('#game3')"))
                if k == "fly": await p.touchscreen.tap(150, 350); await p.wait_for_timeout(200); ok("fly: a tap starts the flight", await p.evaluate("$('#game3').fly.go"))
        if "rules" in PART:
            await play("slash"); r = await p.evaluate("""(()=>{const g=$('#game3').slash,d=$('#game3');g.list.length=0;g.toss();const f=Object.assign(g.list[0],{k:'apple',delay:0});g.list.length=0;g.list.push(f);f.x=150;f.y=300;f.vx=f.vy=0;const was=g.pts;for(let i=0;i<30;i++)g.cut([100,300+i%3],[200,300+i%3]);return[g.pts-was,g.list.length]})()""")
            ok("slash: one fruit is cut once", r == [1, 2], r)
            # where things end up on the glass, not in the world: that is what a player calls right
            await play("penalty"); SX = "(()=>{const d=$('#game3'),q=d.penalty;return q.screen()})()"
            for name, dx, sign in (("right", 110, 1), ("left", -110, -1)):
                await p.wait_for_function("$('#game3').penalty.phase==='aim'&&$('#game3').penalty.mine()", timeout=30000); await p.wait_for_timeout(700); a = await p.evaluate(SX); await swipe(150, 480, 150 + dx, 300)
                await p.wait_for_function("$('#game3').penalty.phase==='after'", timeout=15000); b = await p.evaluate(SX); ok(f"penalty: a shot to the {name} goes {name}", (b["ball"] - .5) * sign > .02, b)
                await p.wait_for_function("$('#game3').penalty.phase==='aim'&&!$('#game3').penalty.mine()", timeout=15000); await p.wait_for_timeout(700); await swipe(150, 480, 150 + dx, 420)
                await p.wait_for_function("$('#game3').penalty.phase==='after'", timeout=15000); b = await p.evaluate(SX); ok(f"penalty: a dive to the {name} goes {name}", (b["keeper"] - .5) * sign > .05, b)
        if "speed" in PART:
            cdp = await ctx.new_cdp_session(p)
            await play("snakes"); ms = await p.evaluate("""(()=>{const d=$('#game3'),g=d.snakes,t=b=>{for(const p of g.all){p.len=220;p.dead=0;p.safe=9;p.boost=b}d.run.step(.001,false);for(const p of g.all){p.boost=b;p.x=g.me.x+p.i*9;p.y=g.me.y+p.i*9;p.body.forEach((q,i)=>{q[0]=g.me.x+Math.cos(i/9)*(60+i/3);q[1]=g.me.y+Math.sin(i/9)*(60+i/3)})}const x=$('#game3 canvas').getContext('2d'),s=performance.now();for(let i=0;i<20;i++){d.run.draw(.016);x.getImageData(0,0,1,1)}return(performance.now()-s)/20};t(0);return[t(0),t(1)]})()""")
            ok("snakes: speeding up costs about the same as not", ms[1] < ms[0] * 1.6 and ms[1] < 25, [round(x, 1) for x in ms]); await p.evaluate("$('#game3').run.draw(.016)"); await p.screenshot(path=str(Path(__file__).with_name('snake.png')))
            await play("tower"); await cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4}); same = []
            for i in range(5):
                await p.evaluate("(()=>{window.gl0=$('#game3').gl;const g=$('#game3').tower;g.cur[g.cur.ax]=50;g.drop()})()"); await p.wait_for_function("!$('.g3end').hidden"); t = time.time(); await p.tap("[data-again]")
                await p.wait_for_function("$('.g3end')?.hidden&&$('#game3')?.tower?.cur&&$('#game3').tower.n===0", timeout=20000); same.append((round(time.time() - t, 2), await p.evaluate("gl0===$('#game3').gl")))
                await p.touchscreen.tap(150, 200); await p.wait_for_timeout(200); ok(f"tower: round {i+2} answers a tap", await p.evaluate("(g=>g.n===1||!g.cur)($('#game3').tower)"))
                if not await p.evaluate("$('.g3end').hidden"): await p.tap("[data-again]"); await p.wait_for_function("$('.g3end')?.hidden&&$('#game3')?.tower?.cur", timeout=20000)
            ok("tower: play again keeps the graphics it already has", all(s[1] for s in same), same)
            await p.evaluate("$('#game3').close()"); ok("leaving gives the graphics memory back", await p.evaluate("!gl3"))
        real = [e for e in errs if e.startswith(("E ", "error")) and "404" not in e]; ok("no errors", not real, real[:3])
        await br.close(); sys.exit(1 if bad else 0)
asyncio.run(main())
