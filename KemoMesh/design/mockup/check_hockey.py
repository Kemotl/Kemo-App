"""The puck must never stay stuck: every edge and corner, with both mallets pressing it, and long random play.
Run: py -3 check_hockey.py"""
import asyncio, functools, http.server, json, sys, threading
from pathlib import Path
from playwright.async_api import async_playwright

assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
# longest time the puck stayed inside a circle of 30, in seconds of play
PLAY = """([x,y,hunt,secs])=>{const d=$('#game3'),h=d.hockey,k=h.puck,m=h.m[0];if(x!==null)Object.assign(k,{x,y,vx:0,vy:0});let ax=k.x,ay=k.y,at=0,worst=0,where=null,out=0;
 for(let i=0;i<secs*60;i++){if(hunt){m.x+=(k.x+Math.sin(i/37)*hunt-m.x)*.3;m.y+=(k.y+Math.cos(i/53)*hunt-m.y)*.3}d.run.step(1/60,false);if(!isFinite(k.x+k.y))return{nan:true};
  if(k.x<17||k.x>343||k.y<-45||k.y>685)out++;
  if(Math.hypot(k.x-ax,k.y-ay)>30){ax=k.x;ay=k.y;at=i}else if((i-at)/60>worst){worst=(i-at)/60;where=[Math.round(k.x),Math.round(k.y)]}if(!d.querySelector('.g3end').hidden)break}return{worst,where,out}}"""

async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(channel="chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        p = await br.new_page(viewport={"width": 240, "height": 480}); errors = []
        p.on("pageerror", lambda e: errors.append(str(e)))
        async def engine(raw):
            m = json.loads(raw); r = {"t": "answer", "n": m["n"], "ok": True}
            if m["c"] == "boot": r.update(email="a@b.co", me={"user": "kemo", "name": "Kemo", "color": "#5b3df5"}, cloud=True, hasOnline=True, requests=[], sent=[], calls=[], peers=[], contacts=[])
            if m["c"] == "specs": r.update(ram=2800, low=False, cores=8, sdk=29, perf=0, hz=60, ghz=1800, saver=False)
            if m["c"] == "sounds": r.update(ring="ring_ripple", note="note_drop", rings=[], notes=[])
            if m["c"] == "settings": r.update(version="test", battery=True, notify=True)
            if m["c"] == "stories": r["list"] = []
            if not p.is_closed(): await p.evaluate("e=>fromEngine(e)", r)
        await p.expose_function("toEngine", lambda raw: asyncio.ensure_future(engine(raw)) and None)
        await p.add_init_script("window.buzz={postMessage:s=>toEngine(s)};localStorage.setItem('asked','1');localStorage.setItem('gamequiet','true')")
        await p.goto(f"http://127.0.0.1:{srv.server_port}/index.html"); await p.wait_for_function("here==='chats'"); await p.evaluate("document.documentElement.dataset.gfx='low'")
        cases = [(x, y, h, 15) for x, y in ((23, 23), (337, 23), (23, 617), (337, 617), (23, 200), (337, 200), (23, 320), (337, 320), (180, 320), (110, 23), (250, 617)) for h in (0, 6)] + [(None, None, h, 300) for h in (4, 18, 45, 90)]
        bad = 0
        for level in ("easy", "hard"):
            for c in cases:
                await p.evaluate("async l=>{$('#game3')?.close();await startGame('hockey',{level:l,seed:7,players:[{n:'Kemo',c:'#5b3df5',me:1}],bots:1})}", level)
                await p.evaluate("for(let i=0;i<70;i++)$('#game3').run.step(1/60,false)")
                r = await p.evaluate(PLAY, list(c)); ok = not r.get("nan") and r["worst"] < 4.5 and not r["out"]; bad += not ok
                if not ok: print("FAIL", level, c, r, flush=True)
        print("FAIL" if bad or errors else "PASS", bad, "of", 2 * len(cases), "stuck", errors[:3]); await br.close(); sys.exit(1 if bad or errors else 0)
asyncio.run(main())
