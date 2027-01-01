"""Exercises the prototype in Chrome and saves screenshots. Usage: check.py signup|features|media|duo|low <folder for screenshots>"""
import sys, asyncio
from pathlib import Path
from playwright.async_api import async_playwright

design = Path(__file__).resolve().parent.parent
part, shots = sys.argv[1], Path(sys.argv[2])
shots.mkdir(parents=True, exist_ok=True)
fails, errors = [], []


def ok(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name, extra)
    if not cond:
        fails.append(name)


async def open_page(b, name, w=390, h=844):
    p = await b.new_page(viewport={"width": w, "height": h}, device_scale_factor=1)
    p.set_default_timeout(5000); p.set_default_navigation_timeout(25000)
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    await p.goto((design / name.split("?")[0]).as_uri() + ("?" + name.split("?")[1] if "?" in name else ""))
    await p.wait_for_timeout(700)
    return p


async def snap(p, name):
    await p.screenshot(path=str(shots / f"{name}.png"))


async def center(loc):
    r = await loc.bounding_box()
    return r["x"] + r["width"] / 2, r["y"] + r["height"] / 2


async def here(p):
    return await p.evaluate("here")


async def signup(b):
    p = await open_page(b, "prototype.html")
    ok("opens on sign-in", await here(p) == "sign")
    await p.fill("#em", "wrong"); await p.click("#se")
    ok("bad email is refused", "like you@" in await p.inner_text("#eh"))
    await p.fill("#em", "ali.hassan@example.com"); await p.click("#se"); await p.wait_for_timeout(700)
    ok("email goes to the code step", await here(p) == "code")
    await p.keyboard.type("48a2917"); await p.wait_for_timeout(200); await snap(p, "code"); await p.wait_for_timeout(1300)
    ok("6 digits go to username", await here(p) == "user", await p.input_value("#un"))
    await p.fill("#un", "omar"); await p.wait_for_timeout(600)
    ok("taken username is refused", "taken" in await p.inner_text("#uh") and await p.is_disabled("#uc"))
    await p.fill("#un", "ab"); await p.wait_for_timeout(500)
    ok("short username is refused", await p.is_disabled("#uc"))
    await p.fill("#un", "Ali Hassan!"); await p.wait_for_timeout(600)
    ok("spaces become underscores", await p.input_value("#un") == "Ali_Hassan")
    await p.fill("#dn", "Ali"); await p.locator(".cols button").nth(2).click(); await p.wait_for_timeout(700); await snap(p, "username")
    await p.click("#uc"); await p.wait_for_timeout(2100)
    ok("tour starts after sign-up", await p.is_visible("#tour .cardt")); await snap(p, "tour-1")
    x, y = await center(p.locator("#dock"))
    await p.mouse.move(60, y); await p.mouse.down(); await p.wait_for_timeout(400); await p.mouse.move(300, y, steps=8); await p.wait_for_timeout(200); await p.mouse.up(); await p.wait_for_timeout(2300)
    ok("holding the menu moves the tour on", "Add friends" in await p.inner_text("#tour h2")); await snap(p, "tour-2")
    for t in ("Share without", "Ask Buzz AI", "Make it yours", "Hold a message"):
        await p.click("#tour [data-nx]"); await p.wait_for_timeout(1300)
        ok("tour step: " + t, t in await p.inner_text("#tour h2"))
    await snap(p, "tour-5")
    m = p.locator(".msgs .bub").nth(1); x, y = await center(m)
    await p.mouse.move(x, y); await p.mouse.down(); await p.wait_for_timeout(1300); await snap(p, "tour-react")
    ex, ey = await center(p.locator("#rx .em button").nth(3)); await p.mouse.move(ex, ey, steps=6); await p.wait_for_timeout(150); await p.mouse.up(); await p.wait_for_timeout(3000)
    ok("slide to an emoji reacts", await p.locator(".msgs .re").inner_text() == "🔥")
    ok("reacting moves the tour on", "Record" in await p.inner_text("#tour h2")); await snap(p, "tour-6")
    x, y = await center(p.locator("#micb")); await p.mouse.move(x, y); await p.mouse.down(); await p.wait_for_timeout(1500); await p.mouse.up(); await p.wait_for_timeout(2600)
    ok("recording moves the tour on", "Send anything" in await p.inner_text("#tour h2"))
    await p.click("#tour [data-nx]"); await p.wait_for_timeout(1300); await snap(p, "tour-end")
    await p.click("#tour [data-nx]"); await p.wait_for_timeout(700)
    ok("tour ends in Add a friend", await p.is_visible("#fu") and await p.is_hidden("#tour"))
    await p.fill("#fu", "nobody_here"); await p.wait_for_timeout(700); ok("unknown friend is explained", "No one uses" in await p.inner_text("#fh"))
    await p.fill("#fu", "@Hana"); await p.wait_for_timeout(1000); await snap(p, "friend-found")
    await p.click("#fr button"); await p.wait_for_timeout(330); await snap(p, "friend-sending"); await p.wait_for_timeout(3900)
    ok("accepted friend becomes a chat", await p.locator('[data-chat="hana"]').count() == 1 and await p.is_hidden("#modal"))
    await p.wait_for_selector(".req", timeout=12000); await p.evaluate("$('#chats').scrollTop=0"); await p.wait_for_timeout(600); await snap(p, "friend-request")
    await p.click("[data-yes]"); await p.wait_for_timeout(1200)
    ok("accepting a request makes a chat", await p.locator('[data-chat="laila"]').count() == 1 and await p.locator(".req").count() == 0)
    await p.close()


async def features(b):
    p = await open_page(b, "prototype.html?screen=chats")
    # menu drop switch
    ok("both pinned chats fit", await p.evaluate("$$('.pin').every(e=>at(e).x+at(e).w<=$('#app').offsetWidth)"))
    x, y = await center(p.locator("#dock"))
    async def hold():
        await p.mouse.move(60, y); await p.mouse.down(); await p.wait_for_timeout(700); o = float(await p.evaluate("getComputedStyle($('#dk-tip')).opacity")); await p.mouse.up(); await p.wait_for_timeout(300); return o
    ok("menu drop is on by default", await hold() > .9)
    await p.evaluate("go('me')"); await p.wait_for_timeout(700); await snap(p, "me")
    await p.click('#me [data-tg=clone]'); ok("menu drop can be turned off", await hold() < .05); await p.evaluate("go('me')"); await p.wait_for_timeout(500); await p.click('#me [data-tg=clone]')
    # search
    await p.evaluate("go('chats')"); await p.wait_for_timeout(700); await p.fill("#chats .search input", "tickets"); ok("search finds a file", await p.locator("#rows .row").count() == 1)
    await p.fill("#chats .search input", "zzzz"); ok("search explains no results", "Nothing matches" in await p.inner_text("#rows")); await p.fill("#chats .search input", "")
    # text, reply, copy, delete
    await p.click('[data-chat="nour"]'); await p.wait_for_timeout(900)
    await p.fill(".comp .f textarea", "<img src=x onerror=alert(1)> hi"); await p.click("#micb"); await p.wait_for_timeout(500)
    ok("messages are plain text", await p.locator(".msgs .bub img").count() == 0)
    await p.wait_for_timeout(1400); ok("friend is typing", await p.locator(".typing").count() == 1); await p.wait_for_timeout(1900)
    ok("reply arrives and ticks turn read", await p.locator(".msgs .bub").count() == 3 and await p.locator(".st.read").count() == 1)
    await p.locator(".msgs .bub").nth(0).click(button="right"); await p.wait_for_timeout(900); await p.click("#rx .act2 button >> nth=0"); await p.wait_for_timeout(500)
    await p.fill(".comp .f textarea", "Yes!"); await p.click("#micb"); await p.wait_for_timeout(600); ok("reply quotes the message", "See you at the club" in await p.locator(".msgs .q").inner_text())
    await p.locator(".msgs .bub").nth(0).click(button="right"); await p.wait_for_timeout(700); n = await p.locator(".msgs .bub:not(.typing)").count(); await p.click("#rx .act2 button >> nth=2"); await p.wait_for_timeout(700)
    ok("delete removes the message", await p.locator(".msgs [data-id]").first.inner_text() != "" and "See you at the club" not in await p.evaluate("CH.nour.msgs.map(m=>m.txt).join()"))
    await p.wait_for_timeout(2600)
    d = p.locator(".msgs .bub").nth(0); await d.dblclick(position={"x": 12, "y": 12}); await p.wait_for_timeout(500); ok("double-tap adds a heart", await d.locator(".re").count() == 1)
    # reactions film
    await p.click('.chead [data-go=chats]'); await p.wait_for_timeout(700); await p.click('[data-chat="sahel"]'); await p.wait_for_timeout(1000); await snap(p, "chat")
    m = p.locator(".msgs .bub").nth(1); x, y1 = await center(m); await p.mouse.move(x, y1); await p.mouse.down(); await p.wait_for_timeout(470); await snap(p, "react-1"); await p.wait_for_timeout(900)
    ex, ey = await center(p.locator("#rx .em button").nth(0)); await p.mouse.move(ex, ey, steps=5); await p.wait_for_timeout(350); await snap(p, "react-2"); await p.mouse.up(); await p.wait_for_timeout(230); await snap(p, "react-3"); await p.wait_for_timeout(520); await snap(p, "react-4"); await p.wait_for_timeout(700)
    ok("chat screen stays in place", await p.evaluate("[$('#app'),$('#chat')].every(e=>e.scrollTop===0&&e.scrollLeft===0)"))
    ok("reaction lands", await m.locator(".re").count() == 1)
    # voice: hold-send, slide-cancel, tap-lock
    x, y1 = await center(p.locator("#micb")); n = await p.locator(".msgs .bub").count()
    await p.mouse.move(x, y1); await p.mouse.down(); await p.wait_for_timeout(170); await snap(p, "voice-1"); await p.wait_for_timeout(1900); await snap(p, "voice-2"); await p.mouse.up(); await p.wait_for_timeout(200); await snap(p, "voice-3"); await p.wait_for_timeout(700)
    ok("hold and release sends voice", await p.locator(".msgs .bub:not(.typing)").count() == n + 1); await snap(p, "voice-4")
    c = await p.evaluate("CH.sahel.msgs.filter(m=>m.me).length"); await p.mouse.move(x, y1); await p.mouse.down(); await p.wait_for_timeout(900); await p.mouse.move(x - 130, y1, steps=6); await p.wait_for_timeout(1100); await p.mouse.up()
    ok("slide left deletes the recording", await p.evaluate("CH.sahel.msgs.filter(m=>m.me).length") == c and not await p.evaluate("rec.on"))
    await p.click("#micb"); await p.wait_for_timeout(1200); ok("quick tap keeps recording", await p.evaluate("rec.on")); await p.click("#micb"); await p.wait_for_timeout(700)
    ok("second tap sends it", await p.evaluate("CH.sahel.msgs.filter(m=>m.me).length") == c + 1)
    ok("chat screen stays in place", await p.evaluate("[$('#app'),$('#chat')].every(e=>e.scrollTop===0&&e.scrollLeft===0)"))
    v = p.locator(".msgs .bub .play").last; await v.click(); await p.wait_for_timeout(400); ok("voice plays", await p.locator(".wave.playing").count() == 1); await v.click()
    await p.close()


async def media(b):
    p = await open_page(b, "prototype.html?screen=chat")
    await p.click("#attb"); await p.wait_for_timeout(230); await snap(p, "file-1"); await p.wait_for_timeout(800); await snap(p, "file-2")
    pic = design / "icons/icons.png"
    async with p.expect_file_chooser() as fc: await p.click("#att button >> nth=0")
    await (await fc.value).set_files(str(pic)); await p.wait_for_timeout(260); await snap(p, "file-3"); await p.wait_for_timeout(700)
    ok("picked photo waits in the tray", await p.is_visible("#tray") and "Original quality" in await p.inner_text("#tray")); await p.click("#micb"); await p.wait_for_timeout(1100); await snap(p, "file-4"); await p.wait_for_timeout(1700)
    ok("photo is sent at full size", "Full quality, " in await p.locator(".msgs .bub.me").last.inner_text())
    await p.wait_for_timeout(3000); await p.click("#attb"); await p.wait_for_timeout(900)
    async with p.expect_file_chooser() as fc: await p.click("#att button >> nth=2")
    await (await fc.value).set_files([str(design / "mockup/app.js"), str(design / "mockup/app.css")]); await p.wait_for_timeout(600); await p.click("#micb"); await p.wait_for_timeout(2600)
    ok("two files are sent", await p.evaluate("CH.sahel.msgs.filter(m=>m.k==='file'&&m.me&&m.p===1).length") == 2)
    # calls
    await p.wait_for_timeout(3000); await p.click("#ch-call"); await p.wait_for_timeout(260); await snap(p, "call-1"); await p.wait_for_timeout(1000); await snap(p, "call-2"); await p.wait_for_timeout(1650); await snap(p, "call-3"); await p.wait_for_timeout(1000); await snap(p, "call-4")
    ok("call connects", ":" in await p.inner_text("#call-s"))
    for k in ("spk", "vid", "mute"): await p.click(f"#call [data-c={k}]")
    await p.wait_for_timeout(700); ok("speaker, video and mute toggle", await p.locator("#call .ctl [aria-pressed=true]").count() == 3); await snap(p, "call-video")
    await p.click("#call .ctl .end"); await p.wait_for_timeout(200); await snap(p, "call-5"); await p.wait_for_timeout(1000); ok("ending returns to the chat", await here(p) == "chat")
    await p.click(".chead [data-go=chats]"); await p.wait_for_timeout(700)
    # group, share, calls, nearby
    await p.click("#newgroup"); await p.wait_for_timeout(600); await p.click("#gg"); ok("group needs a name", "name" in await p.inner_text("#gh")); await p.fill("#gn", "Football"); await p.locator("#modal .pick").nth(0).click(); await p.locator("#modal .pick").nth(1).click(); await snap(p, "group"); await p.click("#gg"); await p.wait_for_timeout(1300)
    ok("group is created", await p.inner_text("#ch-name") == "Football" and "3 members" in await p.inner_text("#ch-sub")); await p.click(".chead [data-go=chats]"); await p.wait_for_timeout(600)
    await p.click("#dock [data-tab=calls]"); await p.wait_for_timeout(700); ok("call history is kept", await p.locator("#crow .row").count() == 5); await p.click("#newcall"); await p.wait_for_timeout(600); ok("call picker opens", await p.locator("#modal .pick").count() >= 4); await p.keyboard.press("Escape"); await p.wait_for_timeout(500); ok("Escape closes a sheet", await p.is_hidden("#modal"))
    await p.click("#dock [data-tab=nearby]"); await p.wait_for_timeout(700); await p.click('button.dev[data-u="salma"]', force=True); ok("pick a nearby phone", "Salma" in await p.inner_text("#nt"))
    async with p.expect_file_chooser() as fc: await p.click("[data-n=photo]")
    await (await fc.value).set_files(str(pic)); await p.wait_for_timeout(1200); await snap(p, "nearby-send"); await p.wait_for_timeout(2300); ok("nearby send finishes", "Sent to Salma" in await p.inner_text("#nt"))
    await p.click("#nearby [data-share]"); await p.wait_for_timeout(600); ok("share sheet shows the username", "@kemo_otak" in await p.inner_text("#modal .ms")); await p.click("#cp"); await p.keyboard.press("Escape"); await p.wait_for_timeout(500)
    # settings
    await p.click("#dock [data-tab=me]"); await p.wait_for_timeout(700); await p.click("#retour"); await p.wait_for_timeout(1200); ok("tour can be replayed", await p.is_visible("#tour .cardt")); await p.click("#tour [data-x]"); await p.wait_for_timeout(500); ok("tour can be skipped", await p.is_hidden("#tour"))
    await p.click("#dock [data-tab=me]"); await p.wait_for_timeout(700); await p.click("#out"); await p.wait_for_timeout(700); ok("sign out", await here(p) == "sign")
    dead = await p.evaluate("""()=>$$('button').filter(b=>!b.onclick&&!b.closest('[data-go],[data-chat],[data-ring],#dock,#dockpane,#chat,#reqs,.req')&&!['micb'].includes(b.id)&&!b.classList.contains('grab')&&!b.classList.contains('re')).map(b=>b.id||b.textContent.trim()||b.getAttribute('aria-label'))""")
    # this page is the prototype; some buttons get their work only in the app, from the app's own scripts
    wired = "".join((Path(__file__).parent / f).read_text(encoding="utf-8") for f in ("native.js", "more.js", "ai.js", "story.js"))
    dead = [b for b in dead if f"'#{b}'" not in wired]
    ok("no dead buttons", not dead, dead)
    await p.close()


async def duo(b):
    p = await open_page(b, "two-phones.html", 900, 900)
    A, B = [f for f in p.frames if "?p=" in f.url]
    async def join(f, user, name):
        await f.click("#sg"); await p.wait_for_timeout(700); await f.fill("#un", user); await f.fill("#dn", name); await p.wait_for_timeout(700); await f.click("#uc"); await p.wait_for_timeout(1700); await f.click("#tour [data-x]"); await p.wait_for_timeout(400)
    await join(A, "kemo", "Kemo")
    await B.click("#sg"); await p.wait_for_timeout(600); await B.fill("#un", "kemo"); await p.wait_for_timeout(700); ok("same username is refused on phone B", "taken" in await B.inner_text("#uh"));
    await B.fill("#un", "ziad"); await B.fill("#dn", "Ziad"); await p.wait_for_timeout(700); await B.click("#uc"); await p.wait_for_timeout(1700); await B.click("#tour [data-x]"); await p.wait_for_timeout(500)
    await snap(p, "duo-1")
    await A.click("#newchat"); await p.wait_for_timeout(500); await A.fill("#fu", "ziad"); await p.wait_for_timeout(900); await A.click("#fr button"); await p.wait_for_timeout(1300)
    ok("request reaches phone B", "Kemo" in await B.inner_text("#reqs")); await snap(p, "duo-2")
    ok("no chat before accepting", await A.evaluate("!CH.ziad"))
    await B.click("[data-yes]"); await p.wait_for_timeout(1200); await A.evaluate("closeSheet()"); await p.wait_for_timeout(500)
    ok("both phones get the chat", await A.evaluate("!!CH.ziad") and await B.evaluate("!!CH.kemo"))
    await A.click('[data-chat="ziad"]'); await p.wait_for_timeout(800); await A.fill(".comp .f textarea", "Hi Ziad!"); await A.click("#micb"); await p.wait_for_timeout(600)
    ok("unread badge and delivered ticks", await B.evaluate("CH.kemo.unread") == 1 and await A.evaluate("CH.ziad.msgs.at(-1).st") == 2)
    await B.click('[data-chat="kemo"]'); await p.wait_for_timeout(900); ok("message read on B, read ticks on A", "Hi Ziad!" in await B.inner_text(".msgs") and await A.evaluate("CH.ziad.msgs.at(-1).st") == 3)
    await B.type(".comp .f textarea", "أهلا kemo"); await p.wait_for_timeout(300); ok("typing shows on A", await A.locator(".typing").count() == 1); await B.click("#micb"); await p.wait_for_timeout(700)
    ok("reply arrives, typing stops", "kemo" in await A.inner_text(".msgs") and await A.locator(".typing").count() == 0)
    await A.locator(".msgs .bub").last.dblclick(position={"x": 10, "y": 10}); await p.wait_for_timeout(600); ok("reaction shows on B", await B.locator(".msgs .re").count() == 1)
    pic = design / "icons/icons.png"
    await A.set_input_files("#fp", str(pic)); await p.wait_for_timeout(500); await A.click("#micb"); await p.wait_for_timeout(2900)
    ok("photo arrives in full on B", await B.evaluate("(async()=>{const m=CH.kemo.msgs.at(-1),r=await new Promise(z=>{const i=new Image();i.onload=()=>z(i.naturalWidth);i.onerror=()=>z(0);i.src=m.url});return r>0&&m.size===" + str(pic.stat().st_size) + "})()"))
    await snap(p, "duo-3")
    await B.click("#ch-call"); await p.wait_for_timeout(1300); ok("call rings on A", await A.evaluate("$('#call').dataset.st") == "ringing"); await snap(p, "duo-4")
    await A.click("#acc"); await p.wait_for_timeout(1500); ok("call connects on both", await A.evaluate("$('#call').dataset.st") == "on" and await B.evaluate("$('#call').dataset.st") == "on")
    await A.click("#call .ctl .end"); await p.wait_for_timeout(1300); ok("hanging up ends both", await A.evaluate("here") == "chat" and await B.evaluate("here") == "chat")
    await A.click("#ch-call"); await p.wait_for_timeout(900); await B.click("#dec"); await p.wait_for_timeout(1300); ok("declining ends the call on A", await A.evaluate("here") == "chat")
    await A.locator(".msgs .bub.me").first.click(button="right"); await p.wait_for_timeout(700); await A.click("#rx .act2 button >> nth=2"); await p.wait_for_timeout(800); ok("delete removes it on both phones", "Hi Ziad!" not in await B.inner_text(".msgs"))
    await p.close()


async def low(b):
    p = await open_page(b, "prototype.html?motion=low", 340, 660)
    await p.click("#sg"); await p.wait_for_timeout(250); await p.fill("#un", "tiny_phone"); await p.wait_for_timeout(600); await snap(p, "small-username"); ok("small screen: name field is clear of the button", await p.evaluate("at($('#uc')).y>=at($('#dn')).y+at($('#dn')).h+8")); await p.click("#uc"); await p.wait_for_timeout(600); await snap(p, "small-tour")
    for i in range(7):
        box = await p.locator("#tour .cardt").bounding_box(); ok(f"small screen: tour card {i + 1} fits", box["y"] >= 0 and box["y"] + box["height"] <= 660, round(box["y"])); await p.click("#tour [data-nx]"); await p.wait_for_timeout(300)
    await p.click("#tour [data-x]"); await p.wait_for_timeout(200)
    await p.evaluate("openChat('sahel')"); await p.wait_for_timeout(250); m = p.locator(".msgs .bub").last; await m.click(button="right"); await p.wait_for_timeout(200); await snap(p, "small-react"); await p.locator("#rx .em button").nth(2).click(); await p.wait_for_timeout(150); ok("low: reaction works", await m.locator(".re").count() == 1)
    await p.click("#micb"); await p.wait_for_timeout(900); await p.click("#micb"); await p.wait_for_timeout(200); ok("low: voice works", await p.evaluate("CH.sahel.msgs.at(-1).k") == "voice")
    await p.click("#attb"); await p.wait_for_timeout(150); await snap(p, "small-attach"); await p.keyboard.press("Escape")
    await p.click("#ch-call"); await p.wait_for_timeout(200); await snap(p, "small-call"); ok("low: call opens", await here(p) == "call"); await p.click("#call .ctl .end"); await p.wait_for_timeout(200); ok("low: call ends", await here(p) == "chat")
    ok("low: no looping motion", await p.evaluate("document.getAnimations().filter(a=>a instanceof CSSAnimation&&a.playState==='running').length") == 0)
    await p.close()


async def main():
    async with async_playwright() as pw:
        b = await pw.chromium.launch(channel="chrome")
        try:
            await {"signup": signup, "features": features, "media": media, "duo": duo, "low": low}[part](b)
        except Exception as e:
            fails.append("stopped early"); print("STOPPED", str(e)[:700])
        await b.close()
    print("page errors:", errors[:6]); print("failed:", fails)

asyncio.run(main())
