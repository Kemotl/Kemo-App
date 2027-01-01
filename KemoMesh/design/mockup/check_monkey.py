"""Taps everywhere at random, like a child with the phone, while messages, calls and network changes keep arriving.
Any script error, or a screen that no longer answers, is printed with the taps that led to it.
Run: py -3 check_monkey.py [seconds] [number of phones at once]"""
import asyncio, functools, http.server, json, random, sys, threading, time
from pathlib import Path
from playwright.async_api import async_playwright

assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"
SECONDS, PHONES = int(sys.argv[1]) if len(sys.argv) > 1 else 45, int(sys.argv[2]) if len(sys.argv) > 2 else 4

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
now = int(time.time() * 1000)
def msg(i, me, kind="text", **k): return {"id": i, "me": me, "k": kind, "text": "hello <b>x</b> أهلا", "name": "a.pdf", "size": 50, "mime": {"photo": "image/jpeg", "voice": "audio/webm"}.get(kind, ""), "got": 50, "dur": 4, "lv": [.4] * 30, "at": now - 100000 + hash(i) % 9999, "st": 2, "here": True, **k}
KINDS = ["text", "photo", "voice", "file", "call", "game", "sticker", "note"]
def body(kind): return {"call": '{"video":true,"secs":0,"missed":true}', "game": "X---------", "sticker": "yalla"}.get(kind, "hello <b>x</b> أهلا")
people = [{"id": f"p{i}", "user": f"user{i}", "name": n, "color": "#0f7f8c", "on": i % 2 == 0, "near": i == 0, "unread": i, "safety": "1", "msgs": [msg(f"p{i}m{j}", j % 2, k, text=body(k)) for j, k in enumerate(KINDS)]} for i, n in enumerate(["Omar", "سلمى", "Nour", "Ziad"])]
group = {"id": "g" + "0" * 32, "name": "Trip", "color": "#5b3df5", "group": 3, "admin": True, "on": False, "unread": 1, "members": [{"pub": "a", "name": "Me", "user": "me", "color": "#5b3df5", "admin": True, "me": True}, {"pub": "b", "name": "Omar", "user": "user0", "color": "#0f7f8c"}], "msgs": [msg("gm", False, who="Omar")]}

async def phone(br, seed):
    r = random.Random(seed); errors, trail = [], []
    p = await br.new_page(viewport={"width": 360, "height": 740})
    p.on("pageerror", lambda e: errors.append((str(e)[:260], list(trail[-7:]))))
    p.on("console", lambda m: errors.append((m.text[:260], list(trail[-7:]))) if m.type == "error" and "ERR_" not in m.text and "404" not in m.text else None)
    async def engine(raw):
        m = json.loads(raw); a = {"t": "answer", "n": m["n"], "ok": r.random() > .12 or m["c"] in ("boot", "specs", "settings", "sounds"), "error": "offline"}; c = m["c"]
        if c == "boot": a.update(email="a@b.co", me={"user": "me", "name": "Me", "color": "#5b3df5"}, cloud=True, hasOnline=True, requests=[{"pub": "z", "user": "hana", "name": "Hana", "color": "#7a2f2f"}], sent=[], calls=[["p0", "Voice, 0:10", "8:02", "phone"]], peers=[{"pub": "q", "user": "user0", "name": "Omar", "color": "#0f7f8c", "chat": "p0"}], contacts=people + [group])
        a.update({"update_check": {"found": False}, "specs": dict(ram=8000, low=False, cores=8, sdk=35, perf=34, hz=60, ghz=2900, saver=False), "sounds": dict(ring="ring_ripple", note="note_drop", rings=["ring_ripple", "default"], notes=["note_drop"]), "settings": dict(version="t", battery=True, notify=True), "server": dict(mail=True, google=True),
                  "stories": {"list": [{"id": "s1", "chat": "p0", "name": "Omar", "color": "#0f7f8c", "at": now, "text": "hi", "look": "lava", "snd": True, "title": "x"}, {"id": "s2", "me": True, "at": now, "text": "mine", "likes": ["Omar"]}]},
                  "ai": {"text": "**ok** أهلا", "image": "ai_x" if r.random() < .3 else None}, "ai_log": {"log": []}, "older": {"msgs": []}, "search": {"msgs": [msg("x", 1)]}, "shared": {"msgs": []}, "qr": {"rows": ["10", "01"]}, "qr_show": {"qr": "x"}, "admin": {"yes": True, "count": 1, "users": []}, "mail_code": {"needed": True}, "recovery_show": {"code": "abc"}, "song_search": {"list": [{"song": "https://audio-ssl.itunes.apple.com/itunes-assets/Audio/x.m4a", "name": "Song", "by": "Singer", "art": None}]}, "song_clip": {"text": None}, "song_find": {"song": "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", "title": "S"}, "brain": {"able": True, "list": [{"kind": "smart", "size": 2481831936, "got": 0}, {"kind": "light", "size": 736015744, "got": 9000}]}, "scores": {"list": [{"g": "snakes", "me": True, "n": 40}, {"g": "snakes", "chat": "p0", "n": 50}]}, "find_all": {"list": []}, "tunnel": {"host": "127.0.0.1", "port": 9}}.get(c, {}))
        try: await p.evaluate("e=>fromEngine(e)", a)
        except Exception: pass
    await p.expose_function("toEngine", lambda raw: asyncio.ensure_future(engine(raw)) and None)
    await p.add_init_script("window.buzz={postMessage:s=>toEngine(s)};localStorage.setItem('asked','1');localStorage.setItem('gamequiet','true')")
    await p.goto(f"http://127.0.0.1:{srv.server_port}/index.html"); await p.wait_for_function("here==='chats'")
    NEWS = [lambda: {"t": "msg", "chat": r.choice(["p0", "p1", group["id"]]), "msg": msg(str(r.random()), False)}, lambda: {"t": "typing", "chat": "p0", "on": True}, lambda: {"t": "presence", "chat": "p1", "on": r.random() < .5, "near": False}, lambda: {"t": "cloud", "on": r.random() < .7},
            lambda: {"t": "signal", "chat": "p0", "s": {"k": "ring", "id": str(r.random()), "video": r.random() < .5}}, lambda: {"t": "signal", "chat": "p0", "s": {"k": "hang", "why": "Call ended"}}, lambda: {"t": "signal", "chat": "p0", "s": {"k": "arena", "a": "invite", "id": str(r.random()), "g": r.choice(["strike", "hockey"])}},
            lambda: {"t": "signal", "chat": "p0", "s": {"k": "gring", "id": str(r.random()), "g": group["id"], "video": False}}, lambda: {"t": "remove", "chat": "p0", "id": "p0m0"}, lambda: {"t": "request", "user": {"pub": "k", "user": "karim", "name": "Karim", "color": "#1f6f8f"}}, lambda: {"t": "shared", "text": "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC"}, lambda: {"t": "tab", "tab": "ai"}, lambda: {"t": "stories", "list": []}, lambda: {"t": "unfriend", "chat": "p3"}, lambda: {"t": "scores"}, lambda: {"t": "cast_off"}]
    end = time.time() + SECONDS; taps = 0; stuck = 0
    while time.time() < end:
        try:
            k = r.random()
            if k < .09: e = r.choice(NEWS)(); trail.append("event " + e["t"] + str(e.get("s", {}).get("k", ""))); await p.evaluate("e=>fromEngine(e)", e)
            elif k < .17: trail.append("back"); await p.evaluate("goBack()")
            elif k < .22: trail.append("type"); await p.keyboard.type("ab 12")
            elif k < .30:
                x, y = r.randint(5, 355), r.randint(60, 730); trail.append(f"drag {x},{y}"); await p.mouse.move(x, y); await p.mouse.down(); await p.wait_for_timeout(r.choice([30, 450])); await p.mouse.move(r.randint(5, 355), r.randint(60, 730), steps=4); await p.mouse.up()
            else:
                # only what a finger could really reach: the topmost thing at that point
                spot = await p.evaluate("""s=>{const l=[...document.querySelectorAll('button,[data-chat],.bub,input,textarea')].filter(e=>{const b=e.getBoundingClientRect();if(b.width<4||b.top>innerHeight||b.bottom<0)return false;const x=b.x+b.width/2,y=b.y+b.height/2,t=document.elementFromPoint(x,y);return t&&(e.contains(t)||t.contains(e))});if(!l.length)return null;const e=l[Math.floor(s*l.length)],b=e.getBoundingClientRect();return[b.x+b.width/2,b.y+b.height/2,(e.id||e.getAttribute('aria-label')||e.textContent||e.className).trim().slice(0,24)]}""", r.random())
                if spot: trail.append("tap " + spot[2]); await p.mouse.click(spot[0], spot[1]); taps += 1; stuck = 0
                else:
                    stuck += 1
                    if stuck == 12: errors.append(("nothing on the screen can be tapped: " + await p.evaluate("here+' call='+!!call.c+' '+$('#call').dataset.st+' '+$('#call').className+' '+[...document.querySelectorAll('#app>*')].filter(e=>e.offsetWidth&&e.id).map(e=>e.id).join()"), list(trail[-9:])))
            await p.wait_for_timeout(r.choice([10, 40, 120]))
        except Exception as e:
            if "Target" in str(e) or "closed" in str(e): errors.append(("the page crashed", list(trail[-9:]))); break
            errors.append((str(e)[:200], list(trail[-5:])))
    return taps, errors

async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(channel="chrome", args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
        res = await asyncio.gather(*[phone(br, int(time.time()) + i) for i in range(PHONES)]); await br.close()
    seen = {}
    for _, errs in res:
        for e, t in errs: seen.setdefault(e, t)
    print(sum(n for n, _ in res), "taps,", len(seen), "different problems")
    for e, t in seen.items(): print("-", e.replace("\n", " "), "\n    after:", " > ".join(t).replace("\n", " "))
asyncio.run(main())
