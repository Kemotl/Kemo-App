"""The admin's storage screen talking to a small stand-in that follows the server's rules. Run: py -3 check_admin.py <folder for pictures>"""
import asyncio, functools, http.server, json, sys, threading, time
from pathlib import Path
from playwright.async_api import async_playwright
assets = Path(__file__).resolve().parents[2] / "app/src/main/assets"; shots = Path(sys.argv[1]); shots.mkdir(parents=True, exist_ok=True)
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(assets))); threading.Thread(target=srv.serve_forever, daemon=True).start()
now = int(time.time() * 1000); DAY = 86400000; bad, sent, fail = [], [], []
def ok(what, good, extra=""): print("PASS" if good else "FAIL", what, extra, flush=True); good or bad.append(what)
L = [dict(id=1, name="Cloudflare", ready=True, on=True, limit=1_000_000_000, used=620_000_000, count=41), dict(id=2, name="Backblaze", ready=True, on=True, limit=10_000_000_000, used=3_100_000_000, count=208), dict(id=3, name="Google Drive", ready=False, on=True, limit=15_000_000_000, used=0, count=0)]
V = dict(layers=L, rules=dict(auto=True, share=80, days=7, stop=90), warnings=[], job=None, leftovers=0, moves=[dict(at=now - 3600000, source=1, target=2, n=12, error=None), dict(at=now - 3 * DAY, source=1, target=2, n=0, error="away")])
people = [("mona", 9_400_000, 8), ("karim_x", 8_800_000, 21), ("salma", 7_100_000, 12), ("ziad", 6_000_000, 9)]
async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(channel="chrome"); p = await br.new_page(viewport={"width": 380, "height": 860}, device_scale_factor=2); errs = []
        p.on("pageerror", lambda e: errs.append(str(e))); p.on("console", lambda m: errs.append(m.text) if m.type == "error" and "404" not in m.text else None)
        async def engine(raw):
            m = json.loads(raw); r = {"t": "answer", "n": m["n"], "ok": True}; c = m["c"]
            if c == "boot": r.update(email="a@b.co", me={"user": "kemo", "name": "Kemo", "color": "#5b3df5"}, cloud=True, hasOnline=True, requests=[], sent=[], calls=[], peers=[], contacts=[])
            if c == "specs": r.update(ram=7600, low=False, cores=8, sdk=29, perf=0, hz=60, ghz=2270, saver=False)
            if c == "sounds": r.update(ring="ring_ripple", note="note_drop", rings=[], notes=[])
            if c == "settings": r.update(version="x", battery=True, notify=True)
            if c == "stories": r["list"] = []
            if c == "admin":
                if m["do"] == "am": r["yes"] = True
                if m["do"] == "list": r.update(count=249, users=[])
                if m["do"] == "storage":
                    w = m["what"]; sent.append(m)
                    if fail: r.update(ok=False, error=fail[0])
                    elif w == "list": r["list"] = [dict(username=u, size=s, changed=now - d * DAY) for u, s, d in people] if m["after"] == 0 else []
                    else:
                        if w == "pause": L[m["layer"] - 1]["on"] = m["on"]
                        if w == "rules": V["rules"] = m["rules"]
                        if w == "move" and "username" not in m: a, b = L[m["from"] - 1], L[m["to"] - 1]; b["used"] += a["used"]; b["count"] += a["count"]; V["moves"].insert(0, dict(at=now, source=m["from"], target=m["to"], n=a["count"], error=None)); a["used"] = a["count"] = 0
                        r.update(json.loads(json.dumps(V)))
            await p.evaluate("e=>fromEngine(e)", r)
        await p.expose_function("toEngine", lambda raw: asyncio.ensure_future(engine(raw)) and None); await p.add_init_script("window.buzz={postMessage:s=>toEngine(s)};localStorage.setItem('asked','1')")
        await p.goto(f"http://127.0.0.1:{srv.server_port}/index.html"); await p.wait_for_function("here==='chats'"); await p.evaluate("go('me')"); await p.wait_for_function("!$('#r-admin').hidden")
        async def shot(n): await p.evaluate("document.activeElement.blur()"); await p.wait_for_timeout(1000); await p.screenshot(path=str(shots / f"{n}.png"))
        await p.evaluate("adminRow.click()"); await p.click("#adm-store"); await p.wait_for_selector(".ly"); await shot("storage"); t = await p.inner_text("#lys"); ok("each place, how full, and what is not connected", all(x in t for x in ("620 MB of 1 GB", "62% full", "208 backups", "Not connected")), t[:60]); ok("a place that is not connected has no buttons", await p.locator(".ly.off button").count() == 0)
        await p.click("[data-do=see][data-l='2']"); await p.wait_for_selector("#bkl .found"); await shot("backups"); ok("no button for more when there is no more", not await p.is_visible("#bkm")); ok("sizes keep one decimal", "9.4 MB" in await p.inner_text("#bkl")); await p.click("#bkl .pill >> nth=0"); await p.wait_for_function("document.querySelectorAll('#bkl .found').length===3"); ok("one backup can be moved by itself", {k: sent[-1][k] for k in ("from", "to", "username")} == {"from": 2, "to": 1, "username": "mona"})
        await p.evaluate("storageSheet()"); await p.wait_for_selector(".ly"); n = len(sent); await p.click("[data-do=down][data-l='1']"); ok("moving everything asks twice", len(sent) == n and "Tap again" in await p.inner_text("[data-do=down][data-l='1']")); await p.click("[data-do=down][data-l='1']"); await p.wait_for_function("$('#lys').textContent.includes('249 backups')"); ok("then it moves", sent[-1]["what"] == "move" and sent[-1]["to"] == 2)
        await p.click("[data-do=pause]"); await p.wait_for_function("$('#lys').textContent.includes('Paused')"); ok("a place can be paused", sent[-1] | {"n": 0} == {"c": "admin", "do": "storage", "what": "pause", "layer": 2, "on": False, "n": 0})
        await p.click("#lyr"); await p.wait_for_selector("#srv"); await shot("rules"); await p.click("[data-k=share][data-d='-5']"); await p.click("[data-k=days][data-d='1']"); await p.click("[data-k=stop][data-d='-5']"); await p.click("#srv"); await p.wait_for_selector(".ly"); ok("the rules are saved", next(x for x in reversed(sent) if x["what"] == "rules")["rules"] == {"auto": True, "share": 75, "days": 8, "stop": 85})
        # nearly full, and nothing may run into anything on a narrow phone with long names and numbers
        L[1].update(name="Backblaze B2 Cloud Storage, Europe", on=True, used=9_230_000_000_000, limit=9_999_900_000_000, count=128_408); V["warnings"] = [1, 2]; L[0].update(used=951_000_000, count=12_931)
        await p.set_viewport_size({"width": 360, "height": 860}); await p.evaluate("fromEngine({t:'admin_warning',text:'Backblaze is 92% full.'});storageSheet()"); await p.wait_for_function("$('#lys').textContent.includes('128408')||$('#lys').textContent.includes('Nothing more moves')"); await shot("nearly-full")
        ok("the warning is on the screen too", (await p.inner_text("#lys")).count("Nearly full") == 2)
        r = await p.evaluate("""[...document.querySelectorAll('.ly')].map(l=>{const q=s=>l.querySelector(s).getBoundingClientRect(),b=q('.bk'),t=q('.t b'),n=q('.num'),p=q('.pair'),c=l.getBoundingClientRect(),inside=parseFloat(getComputedStyle(l).paddingLeft);return{under:b.top>=p.bottom&&p.top>=Math.max(t.bottom,n.bottom)-1,wide:Math.abs(b.width-(c.width-2*inside))<1,apart:t.right<=n.left,fits:n.right<=c.right-inside+1&&l.querySelector('.num').scrollWidth<=n.width+1}})"""); ok("the bar is on its own line under the text, full width, and nothing overlaps at 360", all(all(x.values()) for x in r), r)
        fail.append("bad_request"); await p.evaluate("storageSheet()"); await p.wait_for_function("$('#lys').textContent.includes('does not have this yet')"); ok("an older server is explained", True)
        ok("no errors", not errs, errs[:3]); await br.close(); sys.exit(1 if bad else 0)
asyncio.run(main())
