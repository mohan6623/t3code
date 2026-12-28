"""Walks a seeded chat and takes a picture of each changed part."""
import pathlib, re, subprocess, sys, time, urllib.parse
import xml.etree.ElementTree as ET

PKG = "com.t3tools.nitrotrial"
BASE = pathlib.Path(sys.argv[1])
OUT = pathlib.Path("out"); OUT.mkdir(exist_ok=True)

def sh(*args, check=False):
    done = subprocess.run(["adb", "shell", *args], capture_output=True, text=True, timeout=60)
    if check and done.returncode: raise SystemExit(done.stdout + done.stderr)
    return done.stdout

def shot(name):
    with open(OUT / f"{name}.png", "wb") as file:
        subprocess.run(["adb", "exec-out", "screencap", "-p"], stdout=file, timeout=60)

def nodes():
    sh("uiautomator", "dump", "/sdcard/ui.xml")
    text = sh("cat", "/sdcard/ui.xml")
    try: return list(ET.fromstring(text).iter("node"))
    except ET.ParseError: return []

def find(pattern):
    return next((n.attrib for n in nodes() if re.search(pattern, n.get("text", ""), re.I)
                 or re.search(pattern, n.get("content-desc", ""), re.I)), None)

def tap(node):
    x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds")))
    sh("input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))

def wait(what, probe, seconds):
    end = time.time() + seconds
    while time.time() < end:
        result = probe()
        if result: print("ok  ", what, flush=True); return result
        time.sleep(1)
    shot("failed"); (OUT / "ui.txt").write_text("\n".join(str(n.attrib) for n in nodes()))
    raise SystemExit(f"FAILED: {what}")


def link(url): sh("am", "start", "-a", "android.intent.action.VIEW", "-d", "'" + url + "'", PKG)
def step(name, seconds=2):
    time.sleep(seconds); shot(name)
    (OUT / f"{name}.txt").write_text("\n".join(f"{n.get('bounds')} {n.get('text')!r} {n.get('content-desc')!r}" for n in nodes()))
    print("shot", name, flush=True)
def optional(name, pattern, seconds=15):
    end = time.time() + seconds
    while time.time() < end:
        node = find(pattern)
        if node: tap(node); step(name); return True
        time.sleep(1)
    step(name + "-missing", 0); print("MISSING", name, pattern, flush=True); return False

try:
    subprocess.run(["adb", "reverse", "tcp:14991", "tcp:14991"], check=True)
    subprocess.run(["adb", "install", "-g", "apks/app-release.apk"], check=True)
    link("t3nitro://connections/new?pairingUrl=" + urllib.parse.quote((BASE / "pair").read_text().strip(), safe=""))
    step("01-pair", 25)
    later = find(r"^later$")
    if later: tap(later); time.sleep(2)
    step("01b-pair")
    sh("input", "tap", "990", "201")
    step("02-paired", 12)
    chat = "t3nitro://threads/" + (BASE / "path").read_text().strip()
    def up(): sh("input", "swipe", "540", "900", "540", "1700", "500")
    def hold(node):
        x1, y1, x2, y2 = map(int, re.findall(r"\d+", node.get("bounds"))); x, y = str((x1+x2)//2), str((y1+y2)//2)
        sh("input", "swipe", x, y, x, y, "900")
    def keyboard(): return "mInputShown=true" in sh("dumpsys", "input_method")
    def check(what, value): print("ok  " if value else "BAD ", what, flush=True)
    def back(): sh("input", "keyevent", "BACK"); time.sleep(1.5)
    def bounds(pattern):
        node = find(pattern); return node and list(map(int, re.findall(r"\d+", node.get("bounds"))))
    TITLE = r"^tidy the release notes and check"; PLUS = r"^add attachment$"
    def editor():
        node = next((n.attrib for n in nodes() if n.get("class") == "android.widget.EditText"), None)
        return node and list(map(int, re.findall(r"\d+", node.get("bounds"))))
    def is_open():
        box, plus = editor(), bounds(PLUS); return bool(box and plus and plus[1] >= box[3] - 20)
    def compose():
        box = editor(); sh("input", "tap", str((box[0] + box[2]) // 2), str((box[1] + box[3]) // 2)); time.sleep(3)
    link(chat)
    wait("the context circle shows", lambda: find(r"^context window"), 60)
    print("ring:", find(r"^context window")["content-desc"], flush=True)
    step("10-rest", 3)
    check("no back button", find(r"^navigate up$") is None)
    up(); up(); step("11-scrolled")
    down = find(r"^scroll to bottom$"); check("arrow", down); print(down and down["bounds"]); down and tap(down); time.sleep(2)
    optional("12-context", r"^context window"); back()
    optional("13-details", TITLE); check("a tap opens the details", find(r"^thread details$"))
    close = find(r"^close$"); tap(close) if close else back(); time.sleep(1)
    hold(find(TITLE)); step("14-hold-menu"); back()
    optional("15-more-menu", r"^more|^options|^thread actions"); back()
    if not find(TITLE): link(chat); time.sleep(3)
    compose(); check("keyboard opens", keyboard()); check("the box opens for typing", is_open()); step("16-typing")
    before = bounds(PLUS); tap(find(PLUS)); time.sleep(2); check("keyboard stays under the plus menu", keyboard()); shot("17-plus-menu")
    back(); check("keyboard still open after the menu closes", keyboard()); check("composer did not move", bounds(PLUS) == before); step("18-menu-closed", 0)
    back(); check("keyboard closed", not keyboard()); check("the box is one line again", not is_open()); step("19-one-line")
    compose(); sh("input", "text", "Hello%sthere"); time.sleep(1); step("20-typed"); back(); step("21-typed-closed"); check("a short draft goes back to one line", not is_open())
    compose(); sh("input", "text", "%sand%splease%scheck%severy%slink%sagain%sbefore%syou%spublish%sthe%snotes"); time.sleep(1); step("22-long"); back(); step("23-long-closed"); check("a long draft stays open", is_open())
    tap(find(r"^context window")); time.sleep(3); back(); time.sleep(1); check("the keyboard stays closed after a sheet", not keyboard()); step("23b-after-sheet")
    for name in OUT.parent.glob("pics/*.png"): subprocess.run(["adb", "push", str(name), "/sdcard/Pictures/"], stdout=subprocess.DEVNULL)
    sh("content", "call", "--uri", "content://media", "--method", "scan_volume", "--arg", "external_primary"); time.sleep(3)
    tap(find(PLUS)); time.sleep(2); tap(find(r"^photo library$")); time.sleep(6); step("24a-picker")
    photos = [n.attrib for n in nodes() if re.search(r"^(photo|image|media)[^s]*\b.*(taken|20\d\d|selected)", n.get("content-desc", ""), re.I)]
    print("photos", [p["content-desc"] for p in photos], flush=True)
    for photo in photos[:6]: tap(photo); time.sleep(1)
    step("24b-picked"); done = find(r"^(add|done|select)\b"); tap(done) if done else print("BAD  no add button", flush=True); time.sleep(6)
    step("24-images")
    strip = bounds(TITLE) and bounds(PLUS); box = editor(); y = str(box[1] - 90)
    shot("25-before-swipe"); sh("input", "swipe", "900", y, "250", y, "400"); step("26-images-swiped"); check("the box shows the pictures", is_open())
    def edge(row=1300):
        raw = subprocess.run(["adb", "exec-out", "screencap"], capture_output=True, timeout=60).stdout
        width = int.from_bytes(raw[:4], "little"); start = len(raw) - width * int.from_bytes(raw[4:8], "little") * 4 + row * width * 4
        line = [sum(raw[start + x * 4:start + x * 4 + 3]) for x in range(width)]
        jumps = [(line[x] - line[x + 6], x + 3) for x in range(width - 6)]
        best = max(jumps); return best[1] if best[0] > 120 else None
    def finger(action, x, y): sh("input", "motionevent", action, str(x), str(y))
    def drag(x1, y1, x2, y2, steps=6):
        finger("DOWN", x1, y1)
        for i in range(1, steps + 1): finger("MOVE", x1 + (x2 - x1) * i // steps, y1 + (y2 - y1) * i // steps)
        time.sleep(0.6); finger("MOVE", x2, y2); finger("UP", x2, y2); time.sleep(1)
    def viewer(name):
        step(name + "-open", 4); print(name, "edge", edge(), flush=True)
        sh("input tap 540 1300; input tap 540 1300"); time.sleep(2); step(name + "-zoomed", 0); first = edge()
        drag(400, 1500, 700, 1500); second = edge(); step(name + "-dragged", 0)
        print(name, "edge zoomed", first, "after a 300 px drag", second, flush=True)
        check(name + ": the picture moves as far as the finger", first and second and abs(second - first - 300) < 25)
        drag(700, 1500, 300, 1500); third = edge(); print(name, "after 400 px back", third, flush=True)
        check(name + ": and as far back", second and third and abs(third - second + 400) < 25)
        sh("input", "swipe", "500", "1500", "700", "1500", "80"); time.sleep(1.5); fourth = edge(); print(name, "after a 200 px flick", fourth, flush=True)
        check(name + ": a flick glides on", fourth is None or (third and fourth - third > 230)); step(name + "-flicked", 0)
    box = editor(); sh("input", "tap", "500", str(box[1] - 60)); viewer("28-attached"); back()
    compose(); step("27-images-typing"); back()
    sh("cmd", "uimode", "night", "yes"); time.sleep(5); link(chat); time.sleep(4)
    step("30-dark"); up(); up(); step("31-dark-scrolled")
    compose(); step("32-dark-typing"); back()
    optional("33-dark-context", r"^context window")
    compact = find(r"^compact context$"); check("compact button", compact)
    if compact: tap(compact); step("34-compact-sent", 4); check("the keyboard stays closed after Compact", not keyboard()); down = find(r"^scroll to bottom$"); tap(down) if down else None; step("34b-bottom", 3); check("/compact is in the chat", find(r"^/compact"))
    plus = bounds(PLUS); sh("input", "tap", "990", str((plus[1] + plus[3]) // 2)); time.sleep(10)
    down = find(r"^scroll to bottom$"); tap(down) if down else None; step("40-sent", 3)
    def orange():
        raw = subprocess.run(["adb", "exec-out", "screencap"], capture_output=True, timeout=60).stdout
        width, height = int.from_bytes(raw[:4], "little"), int.from_bytes(raw[4:8], "little"); start = len(raw) - width * height * 4
        for y in range(320, height - 300, 12):
            for x in range(0, width, 12):
                r, g, b = raw[start + (y * width + x) * 4:start + (y * width + x) * 4 + 3]
                if r > 235 and 150 < g < 180 and b < 30: return x + 20, y + 30
    for _ in range(5):
        spot = orange()
        if spot: break
        up(); time.sleep(1)
    check("the sent picture is in the chat", spot); step("41-sent-picture", 0)
    if spot: sh("input", "tap", str(spot[0]), str(spot[1])); viewer("42-chat"); back()
    back(); step("35-back-leaves"); check("the back gesture leaves the chat", find(r"^context window") is None)
    link("t3nitro://settings/follow-ups"); time.sleep(3)
    for _ in range(4):
        if find(r"^compact and send$"): break
        sh("input", "swipe", "540", "1700", "540", "900", "500"); time.sleep(1)
    step("36-setting", 1); check("the setting is there", find(r"^compact and send$"))
    print("alive", sh("pidof", PKG).strip() or "CRASHED")
finally:
    with open(OUT / "logcat.txt", "w") as file:
        subprocess.run(["adb", "logcat", "-d", "-v", "time"], stdout=file, timeout=60)
