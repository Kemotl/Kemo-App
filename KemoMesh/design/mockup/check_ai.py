"""Buzz AI with no internet: what it says before the download, the download screen, an answer from the phone, and searching your own chats.
Run: py -3 check_ai.py <folder for pictures>"""
import asyncio, functools, http.server, json, sys, threading
from pathlib import Path
from playwright.async_api import async_playwright
assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"; shots = Path(sys.argv[1]); shots.mkdir(parents=True, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets))); threading.Thread(target=srv.serve_forever, daemon=True).start()
bad = []
def ok(what, good, extra=""): print("PASS" if good else "FAIL", what, extra, flush=True); good or bad.append(what)
state = {"ready": None, "getting": None, "list": [{"kind": "smart", "size": 2481831936, "got": 0}, {"kind": "light", "size": 736015744, "got": 0}], "able": True}
async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(channel="chrome", args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"]); ctx = await br.new_context(permissions=["microphone"], viewport={"width": 360, "height": 760}, has_touch=True, is_mobile=True, device_scale_factor=2); p = await ctx.new_page(); errs, asked, spoke = [], [], []
        p.on("pageerror", lambda e: errs.append(str(e))); p.on("console", lambda m: errs.append(m.text) if m.type == "error" and "404" not in m.text else None)
        msg = {"id": "m1", "me": False, "k": "text", "text": "The code of the gate is 4471", "at": 1798000000000, "st": 3, "got": 0, "size": 0, "mime": ""}
        async def engine(raw):
            m = json.loads(raw); c = m["c"]; r = {"t": "answer", "n": m["n"], "ok": True}
            if c == "boot": r.update(email="a@b.co", me={"user": "kemo", "name": "Kemo", "color": "#5b3df5"}, cloud=False, hasOnline=True, requests=[], sent=[], calls=[], peers=[], contacts=[{"id": "ziad", "user": "ziad", "name": "Ziad", "color": "#c2255c", "on": False, "msgs": [msg]}])
            if c == "specs": r.update(ram=7600, low=False, cores=8, sdk=29, perf=0, hz=60, ghz=2270, saver=False)
            if c == "sounds": r.update(ring="ring_ripple", note="note_drop", rings=[], notes=[])
            if c == "settings": r.update(version="test", battery=True, notify=True)
            if c == "stories": r["list"] = []
            if c == "ai" and m.get("voice"): spoke.append(m); await asyncio.sleep(.4); r.update(ok=True, text="Cairo is the capital", heard="what is the capital of Egypt", left={"chats": 9, "images": 9})
            elif c == "ai": r.update(ok=False, error="offline"); asked.append("server")
            if c == "find_all": r["list"] = [{"chat": "ziad", "id": "m1", "text": msg["text"], "me": False, "who": "Ziad", "at": msg["at"]}] if "code" in m["q"] else []
            if c == "brain":
                if m["do"] == "get": state["getting"] = m["kind"]
                if m["do"] == "pause": state["getting"] = None
                r.update({k: v for k, v in state.items() if v is not None})
            if c == "brain_ask":
                asked.append(m["turns"][-1]["text"])
                for t in ("Canberra", "Canberra is the capital"): await p.evaluate("e=>fromEngine(e)", {"t": "brain_part", "id": m["id"], "text": t}); await asyncio.sleep(.25)
                r["text"] = "Canberra is the capital of Australia."
            await p.evaluate("e=>fromEngine(e)", r)
        await p.expose_function("toEngine", lambda raw: asyncio.ensure_future(engine(raw)) and None); await p.add_init_script("window.buzz={postMessage:s=>toEngine(s)};localStorage.setItem('asked','1')")
        await p.goto(f"http://127.0.0.1:{srv.server_port}/index.html"); await p.wait_for_function("here==='chats'"); shot = lambda n: p.screenshot(path=str(shots / f"{n}.png"))
        await p.evaluate("go('ai')"); await p.wait_for_timeout(700); await p.evaluate("aiAsk('capital of Australia?')"); await p.wait_for_selector("[data-brain]"); ok("offline, it says so at once and offers the download", "No internet" in await p.inner_text(".aim.bad") and not asked); await p.wait_for_timeout(500); await shot("offer")
        await p.tap("[data-brain]"); await p.wait_for_selector(".brn"); await p.wait_for_timeout(700); await p.tap("[data-k=smart]"); await p.wait_for_selector("[data-b=pause]"); await p.evaluate("fromEngine({t:'brain_got',kind:'smart',got:1.1e9,size:2481831936})"); await p.wait_for_timeout(500); ok("the download shows how far it is", "1.1 GB of 2.5 GB" in await p.inner_text("#brl")); await shot("download")
        state.update(ready="smart", getting=None); state["list"][0]["got"] = state["list"][0]["size"]; await p.evaluate("e=>fromEngine(e)", {"t": "brain", **{k: v for k, v in state.items() if v is not None}}); await p.wait_for_timeout(300); ok("then it is ready", "Delete" in await p.inner_text("#brl")); await p.evaluate("closeSheet()"); await p.wait_for_timeout(400)
        await p.evaluate("aiAsk('capital of Australia?')"); await p.wait_for_function("$('#ai-log').textContent.includes('of Australia.')"); ok("the phone answers by itself", "without internet" in await p.inner_text("#ai-log") and not "server" in asked, asked)
        await p.evaluate("aiMode('web');aiAsk('code of the gate')"); await p.wait_for_selector("[data-chat=ziad][data-mid]"); await p.wait_for_timeout(700); await shot("answers"); await p.tap("[data-mid=m1]"); await p.wait_for_function("here==='chat'&&openId==='ziad'"); ok("a found message opens its chat", True)
        await p.evaluate("aiMode('image');go('ai');aiAsk('a cat')"); await p.wait_for_function("$('#ai-log').textContent.includes('Drawing needs the internet')"); ok("drawing says it needs the internet", True)
        # talking: offline it says so; online one tap starts and the next sends; what was heard is written down
        await p.evaluate("aiMode('chat');go('ai')"); await p.wait_for_timeout(600); await p.tap("#ai-mic"); await p.wait_for_timeout(300); ok("offline, the microphone says it needs the internet", "needs the internet" in await p.inner_text("#toast") and await p.evaluate("!aiTalk.src"))
        await p.evaluate("fromEngine({t:'cloud',on:true})"); await p.tap("#ai-mic"); await p.wait_for_function("!!aiTalk.src"); await p.wait_for_timeout(1700); await shot("talking"); ok("the recording fits the screen", await p.evaluate("$('#ai form').getBoundingClientRect().right<=innerWidth-10")); await p.tap("#ai-add"); await p.wait_for_timeout(300); ok("the x throws the recording away", not spoke and await p.is_visible("#ai textarea"))
        await p.tap("#ai-mic"); await p.wait_for_function("!!aiTalk.src"); await p.wait_for_timeout(1500); await p.tap("#ai-mic"); await p.wait_for_function("$('#ai-log').textContent.includes('Cairo is the capital')"); ok("it sends the sound and shows what was heard", len(spoke) == 1 and len(spoke[0]["voice"]) > 500 and "what is the capital of Egypt" in await p.inner_text("#ai-log"), len(spoke[0]["voice"])); await p.wait_for_timeout(500); await shot("talked")
        await p.fill("#ai textarea", "hi"); ok("typing brings the send button back", await p.is_visible("#ai-send") and not await p.is_visible("#ai-mic")); await p.fill("#ai textarea", "")
        await p.tap("#ai-mic"); await p.wait_for_function("!!aiTalk.src"); await p.evaluate("go('chats')"); ok("leaving stops the microphone", await p.evaluate("!aiTalk.src"))
        ok("no errors", not errs, errs[:3]); await br.close(); sys.exit(1 if bad else 0)
asyncio.run(main())
