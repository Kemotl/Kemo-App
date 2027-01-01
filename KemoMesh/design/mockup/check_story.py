"""Songs on stories (pick, choose the part, cover, take away, share in from Spotify or Anghami) and faces in groups, with real touches.
Run: py -3 check_story.py <folder for pictures>"""
import asyncio, functools, http.server, io, json, math, struct, sys, threading, wave
from pathlib import Path
from playwright.async_api import async_playwright
assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"; shots = Path(sys.argv[1]); shots.mkdir(parents=True, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets))); threading.Thread(target=srv.serve_forever, daemon=True).start()
b = io.BytesIO(); w = wave.open(b, "wb"); w.setparams((1, 1, 8000, 0, "NONE", "")); w.writeframes(bytes(128 + int(60 * math.sin(i / 6)) for i in range(8000 * 30))); w.close(); TONE = b.getvalue()
PNG = (assets / "games/fly.webp").read_bytes()
PIECE = "https://audio-ssl.itunes.apple.com/itunes-assets/AudioPreview/aaaaaaaaaaaa.m4a"; ART = "https://is1-ssl.mzstatic.com/image/thumb/x/100x100bb.jpg"
bad = []
def ok(what, good, extra=""): print("PASS" if good else "FAIL", what, extra, flush=True); good or bad.append(what)
me = {"user": "kemo", "name": "Kemo", "color": "#5b3df5"}
def text(i, by, t, mine=False): return {"id": f"m{i}", "me": mine, "k": "text", "text": t, "at": 1798000000000 + i * 60000, "st": 3, "who": None if mine else by, "by": None if mine else by.lower(), "got": 0, "size": 0, "mime": ""}
members = [{"pub": "ziad", "name": "Ziad", "user": "ziad", "color": "#c2255c", "photo": "a" * 32}, {"pub": "salma", "name": "Salma", "user": "salma", "color": "#0f7f8c", "photo": "b" * 32}, {"pub": "me", "me": True, "name": "Kemo", "user": "kemo", "color": "#5b3df5"}]
group = {"id": "g1", "name": "El shella", "color": "#0f7f8c", "group": 3, "members": members, "on": False, "msgs": [text(1, "Ziad", "Yalla n3ml eh elnharda?"), text(2, "Ziad", "ana fady"), text(3, "Salma", "ana ma3ako"), text(4, "x", "tamam", True), text(5, "Ziad", "gamda")]}
async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(channel="chrome", args=["--autoplay-policy=no-user-gesture-required"])
        ctx = await br.new_context(viewport={"width": 360, "height": 760}, has_touch=True, is_mobile=True, device_scale_factor=2); p = await ctx.new_page(); errs, sent, go = [], [], []
        p.on("pageerror", lambda e: errs.append(str(e))); p.on("console", lambda m: errs.append(m.text) if m.type == "error" and "404" not in m.text and "ERR_" not in m.text else None)
        await p.route("https://audio-ssl.itunes.apple.com/**", lambda r: r.fulfill(body=TONE, content_type="audio/wav", headers={"Accept-Ranges": "bytes"})); await p.route("https://*.mzstatic.com/**", lambda r: r.fulfill(body=PNG, content_type="image/webp")); await p.route("**/media/**", lambda r: r.fulfill(body=PNG if "image" in r.request.url else TONE, content_type="image/webp" if "image" in r.request.url else "audio/wav"))
        async def engine(raw):
            m = json.loads(raw); c = m["c"]; r = {"t": "answer", "n": m["n"], "ok": True}; sent.append(m)
            if c == "boot": r.update(email="a@b.co", me=me, cloud=True, hasOnline=True, requests=[], sent=[], calls=[], peers=[], contacts=[group, {"id": "ziad", "user": "ziad", "name": "Ziad", "color": "#c2255c", "photo": "a" * 32, "on": True, "msgs": []}])
            if c == "specs": r.update(ram=7600, low=False, cores=8, sdk=29, perf=0, hz=60, ghz=2270, saver=False)
            if c == "sounds": r.update(ring="ring_ripple", note="note_drop", rings=[], notes=[])
            if c == "settings": r.update(version="test", battery=True, notify=True)
            if c == "stories": r["list"] = []
            if c == "intent" and go: r["go"] = go.pop()
            if c == "song_search": r["list"] = [{"song": PIECE, "name": "Tamally Maak", "by": "Amr Diab", "art": ART}]
            if c == "song_find": r.update(song=PIECE, title="Nour El Ain - Amr Diab", art=ART)
            await p.evaluate("e=>fromEngine(e)", r)
        await p.expose_function("toEngine", lambda raw: asyncio.ensure_future(engine(raw)) and None)
        await p.add_init_script("window.buzz={postMessage:s=>toEngine(s)};localStorage.setItem('asked','1');window.playing=[];const P0=Audio.prototype.play;Audio.prototype.play=function(){window.playing.push(this);return P0.call(this)}")
        await p.goto(f"http://127.0.0.1:{srv.server_port}/index.html"); await p.wait_for_function("here==='chats'")
        shot = lambda n: p.screenshot(path=str(shots / f"{n}.png"))
        now = lambda c: [m for m in sent if m["c"] == c]
        # faces in a group
        await p.evaluate("openChat('g1')"); await p.wait_for_timeout(900); ok("a face once for each run of messages", await p.evaluate("document.querySelectorAll('.msgs .from').length") == 3); ok("names are not written in the messages", "Ziad" not in await p.inner_text(".msgs"))
        ok("faces are photos", await p.evaluate("document.querySelectorAll('.msgs .from img.pf').length") == 3); await p.tap(".msgs .from"); await p.wait_for_timeout(300); ok("a tap on the face says the name", await p.inner_text(".fname") == "Ziad"); await shot("group")
        # a song from the list, its part, its cover
        await p.evaluate("go('chats');storyEditor({text:'Good morning'})"); await p.wait_for_timeout(500); await p.tap("[data-k=mus]"); await p.wait_for_selector(".srow"); await p.wait_for_timeout(400); await p.tap(".pick2"); await p.wait_for_selector("#pps"); await p.wait_for_timeout(500)
        await p.tap("#pps [data-s='15']"); await p.evaluate("(r=>{r.value=9;r.dispatchEvent(new Event('input'));r.dispatchEvent(new Event('change'))})($('.part input'))"); await p.wait_for_timeout(700); await shot("part")
        ok("it plays from the chosen second", await p.evaluate("(a=>!a.paused&&a.currentTime>=8.9&&a.currentTime<12)(playing.at(-1))"), await p.evaluate("playing.at(-1).currentTime")); await p.tap("#ppo"); await p.wait_for_selector(".cov"); await p.wait_for_timeout(600)
        bx = await p.locator(".cov").bounding_box(); await p.mouse.move(bx["x"] + 50, bx["y"] + 50); await p.mouse.down(); await p.mouse.move(bx["x"] + 20, bx["y"] + 130, steps=5); await p.mouse.up(); b2 = await p.locator(".cov").bounding_box(); ok("the cover moves with the finger", b2["y"] - bx["y"] > 60, b2["y"] - bx["y"]); await shot("cover")
        ok("only one sound plays", await p.evaluate("new Set(playing.filter(a=>!a.paused)).size") == 1)
        # taking the song away, which used to need a new story
        await p.tap("[data-k=nomus]"); await p.wait_for_timeout(300); ok("the song is gone", await p.evaluate("$('.chipm').hidden&&!$('.cov')&&!playing.some(a=>!a.paused)")); await shot("removed")
        await p.tap("[data-k=mus]"); await p.wait_for_selector(".srow"); await p.wait_for_timeout(400); await p.tap(".pick2"); await p.wait_for_selector("#pps"); await p.wait_for_timeout(400); await p.tap("#pps [data-s='15']"); await p.tap("#ppo"); await p.wait_for_selector(".cov"); await p.wait_for_timeout(400); await p.tap("[data-k=go]"); await p.wait_for_function("!$('#sed')")
        s = now("story_add")[-1]; ok("the story carries the song, its part and its cover", s.get("song") == PIECE and s.get("part") == [0, 15] and s.get("art") == ART and len(s.get("pin") or []) == 3, s)
        # shared in from another app, the page open or not
        go.append({"t": "shared", "text": "Listen https://play.anghami.com/song/123"}); await p.evaluate("fromEngine({t:'intent'})"); await p.wait_for_selector("#sed"); await p.wait_for_selector("#pps"); ok("a song shared from Anghami opens the story", True); await p.tap("#ppo"); await p.wait_for_selector(".cov"); await p.wait_for_timeout(500); await shot("shared"); await p.evaluate("$('#sed').close()")
        go.append({"t": "tab", "tab": "me"}); await p.evaluate("fromEngine({t:'intent'})"); await p.wait_for_function("here==='me'"); ok("a tap on a widget opens its place", True)
        # seen by a friend: the chosen seconds again and again
        await p.evaluate("""a=>{go('chats');viewStory([{id:'s1',chat:'ziad',name:'Ziad',at:Date.now(),text:'Good morning',look:'aurora',song:a[0],title:'Nour El Ain - Amr Diab',art:a[1],part:[15,15],pin:[.5,.4,1]}],0)}""", [PIECE, ART]); await p.wait_for_selector("#story .cov"); await p.wait_for_timeout(700)
        t = await p.evaluate("playing.at(-1).currentTime"); ok("a friend hears the chosen part", 14.9 <= t < 20, t); await shot("seen")
        ok("no errors", not errs, errs[:3]); await br.close(); sys.exit(1 if bad else 0)
asyncio.run(main())
