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
    print(subprocess.run(["adb", "root"], capture_output=True, text=True).stdout, flush=True); time.sleep(4); subprocess.run(["adb", "wait-for-device"], timeout=60)
    [subprocess.run(["adb", "reverse", f"tcp:{p}", f"tcp:{p}"], check=True) for p in (14991, 14992)]
    subprocess.run(["adb", "install", "-g", "apks/app-release.apk"], check=True)
    link("t3nitro://connections/new?pairingUrl=" + urllib.parse.quote((BASE / "pair").read_text().strip(), safe=""))
    step("01-pair", 25)
    later = find(r"^later$")
    if later: tap(later); time.sleep(2)
    step("01b-pair")
    def confirm(): tap(wait("the pairing button", lambda: next((n.attrib for n in nodes() if n.get("content-desc") == "Add environment"), None), 20))
    confirm(); step("02-paired", 10)
    link("t3nitro://connections/new?pairingUrl=" + urllib.parse.quote((BASE / "pair2").read_text().strip(), safe=""))
    step("03-pair2", 5); confirm(); step("03-paired2", 8)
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
    listing = sh("getevent", "-p"); touch = []
    for block in listing.split("add device")[1:]:
        if "multi_touch" in block:
            limits = {k: int(v) for k, v in re.findall(r"\b(0035|0036)\s+: value \d+, min \d+, max (\d+)", block)}
            touch.append((re.search(r"/dev/input/event\d+", block).group(0), limits.get("0035", 32767), limits.get("0036", 32767)))
    touch.sort(key=lambda t: int(re.search(r"\d+$", t[0]).group(0))); print("touch", touch, flush=True)
    device = {}
    def gesture(lines, dev):
        # One write per touch frame, so the events arrive as fast as a finger's do.
        import struct
        path, mx, my = dev; frames = []; out = ["cd /data/local/tmp"]
        for line in lines:
            if line[0] == "sleep": out.append(f"sleep {line[1]}"); continue
            events = []
            for slot, point in enumerate(line[1]):
                if point is None: continue
                events.append((3, 47, slot))
                if point == "up": events.append((3, 57, -1)); continue
                if line[0] == "down": events += [(3, 57, slot + 1), (3, 58, 1024)]
                events += [(3, 53, int(point[0] * mx / 1080)), (3, 54, int(point[1] * my / 2400))]
            events.append((0, 0, 0)); name = f"f{len(frames)}"
            frames.append(b"".join(struct.pack("<qqHHi", 0, 0, *event) for event in events)); out.append(f"cat {name} > {path}")
        folder = pathlib.Path("frames"); folder.mkdir(exist_ok=True)
        for old in folder.iterdir(): old.unlink()
        for index, frame in enumerate(frames): (folder / f"f{index}").write_bytes(frame)
        (folder / "gesture.sh").write_text("\n".join(out))
        subprocess.run(["adb", "push", *map(str, folder.iterdir()), "/data/local/tmp/"], stdout=subprocess.DEVNULL)
        done = subprocess.run(["adb", "shell", "time sh /data/local/tmp/gesture.sh"], capture_output=True, text=True, timeout=60)
        print("gesture", len(frames), "frames", " ".join((done.stdout + done.stderr).split())[:120], flush=True)
    # The project sheet
    link("t3nitro://"); time.sleep(3)
    if not find(r"^projects$"): back(); time.sleep(1)
    step("10-chats", 1)
    def sheet(name): tap(wait("the projects button", lambda: find(r"^projects$"), 20)); step(name, 2)
    def swipe(y1, y2, ms="400"): sh("input", "swipe", "540", str(y1), "540", str(y2), ms); time.sleep(1.5)
    sheet("11-sheet")
    more = find(r"^show \d+ more$"); print("more", more and more["text"], flush=True)
    check("the short list offers the rest", more); check("machines are in reach", find(r"^all environments$")); check("old projects are left out", find(r"^extra 01$") is None)
    check("the repository has its projects' name", find(r"^shop$")); check("no owner in a name", find(r"^acme/") is None)
    tap(more); step("11b-all", 1.5); check("it grew", find(r"^show less$")); check("machines stay in reach", find(r"^all environments$"))
    swipe(1500, 700); step("11c-scrolled", 0); check("the list scrolls", find(r"^all projects$") is None and find(r"^show less$"))
    for _ in range(3): swipe(1500, 700)
    step("11d-end", 0); check("the last project is in reach", find(r"^extra 01$"))
    for _ in range(5): swipe(800, 1500)
    step("11e-top", 0); check("back at the top the sheet is still open", find(r"^all projects$"))
    if find(r"^show less$"): tap(find(r"^show less$"))
    step("11f-less", 1.5); check("it shrank", find(r"^show \d+ more$"))
    if not find(r"^all projects$"): sheet("11f-reopened")
    tap(find(r"^show \d+ more$")); time.sleep(1.5)
    for _ in range(4): swipe(1500, 700)
    if find(r"^extra 01$"): tap(find(r"^extra 01$"))
    step("11g-picked", 2); check("a far project closes the sheet", find(r"^show less$") is None)
    sheet("11h-again"); check("the chosen one is in the short list", find(r"^extra 01$") and find(r"^show \d+ more$"))
    tap(find(r"^shop$")); step("12-shop"); check("the sheet closed", find(r"^all projects$") is None)
    sheet("13-sheet-shop"); chips = [n.attrib for n in nodes() if re.search(r"^all environments$", n.get("text", ""), re.I)]
    y = str(sum(map(int, re.findall(r"\d+", chips[0]["bounds"])[1::2])) // 2)
    sh("input", "tap", "560", y); step("14-machine"); check("the sheet stays for a machine", find(r"^all projects$"))
    tap(find(r"^all environments$")); time.sleep(1.5); tap(find(r"^all projects$")); time.sleep(1); step("15-all")
    # The floating page
    link(chat); wait("the page floats", lambda: find(r"^FAKE PAGE$"), 40); step("20-float", 2)
    def win(): return bounds(r"^FAKE PAGE$")
    def state(): return find(r"^opens=")["text"]
    def size(b): return b and (b[2] - b[0], b[3] - b[1])
    def mid(b): return ((b[0] + b[2]) // 2, (b[1] + b[3]) // 2)
    def lerp(a, b, t): return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
    def path(a, b, steps, pause=0.02, hold=0.0):
        return [("down", [a])] + [e for k in range(1, steps + 1) for e in (("move", [lerp(a, b, k / steps)]), ("sleep", pause))] + ([("sleep", hold)] if hold else []) + [("up", ["up"])]
    start = win(); print("window", start, flush=True)
    dev = None
    for candidate in touch:
        c = mid(start); gesture(path(c, (c[0] - 550, c[1] + 700), 12, hold=0.4), candidate); time.sleep(1)
        if win() != start: dev = candidate; break
    print("touch device", dev, "window", win(), flush=True); step("21-dragged-left", 0)
    left = win(); check("a drag moves it and it rests at the left side", left and left[0] < 60); check("it rests where it was let go", left and abs(mid(left)[1] - mid(start)[1] - 700) < 40)
    c = mid(win()); before = size(win())
    # Two fingers: apart by 2 and turned a quarter of a right angle, held for a picture.
    a, b = (c[0] - 90, c[1]), (c[0] + 90, c[1]); a2, b2 = (c[0] - 130, c[1] - 110), (c[0] + 130, c[1] + 110)
    lines = [("down", [a, None]), ("down", [None, b])] + [e for k in range(1, 13) for e in (("move", [lerp(a, a2, k / 12), lerp(b, b2, k / 12)]), ("sleep", 0.02))] + [("sleep", 3), ("up", [None, "up"]), ("up", ["up", None])]
    import threading
    worker = threading.Thread(target=gesture, args=(lines, dev)); worker.start(); time.sleep(3); shot("22-pinching"); worker.join(); time.sleep(1.2); step("23-pinched", 0)
    after = size(win()); print("size", before, "->", after, flush=True)
    check("two fingers resize it", after and after[0] > before[0] * 1.5); check("it straightens when let go", after and abs(after[0] / after[1] - before[0] / before[1]) < 0.05)
    check("no page opened by all that", "opens=0" in state())
    def double():
        spot = [mid(win())]; gesture([("down", spot), ("up", ["up"]), ("sleep", 0.08), ("down", spot), ("up", ["up"])], dev); time.sleep(1.5)
    double(); one = size(win()); step("24-double-tap", 0); double(); two = size(win()); print("double taps", one, two, flush=True)
    check("a double tap switches the size", one and two and abs(one[0] - two[0]) > 100)
    double() if two[0] > one[0] else None
    c = mid(win()); gesture(path(c, (c[0] + 500, c[1]), 5, pause=0.005), dev); time.sleep(1.2); print("flick right", win(), flush=True); step("25-right", 0)
    check("a flick across rests at the right side", win() and win()[2] > 1020 and win()[0] > 200)
    c = mid(win()); gesture(path(c, (min(c[0] + 330, 1075), c[1]), 10, hold=0.3), dev); time.sleep(1.2); step("26-tucked", 0); raw = win(); print("tucked", raw, flush=True)
    check("the side tucks it away", raw and raw[0] > 960)
    gesture([("down", [(1050, mid(raw)[1])]), ("up", ["up"])], dev); time.sleep(1.8); print("back", win(), flush=True); check("a tap brings it back", win() and win()[2] <= 1060); check("and opens nothing", "opens=0" in state())
    gesture([("down", [mid(win())]), ("up", ["up"])], dev); time.sleep(1.5); check("a tap opens the page", "opens=1" in state())
    # The chat below still scrolls, its end is at its end, and the arrow is over the composer.
    up(); up(); step("27-scrolled"); arrow = bounds(r"^scroll to bottom$"); print("arrow", arrow, flush=True); check("the arrow is by the composer", arrow and arrow[1] > 1500)
    if arrow: tap(find(r"^scroll to bottom$")); time.sleep(1.5)
    step("28-end", 0)
    c = mid(win()); gesture(path(c, (c[0], 1900), 12, hold=0.3), dev); time.sleep(1.2); low = win(); step("29-low", 0); print("low", low, flush=True)
    editor = next(n.attrib for n in nodes() if n.get("class") == "android.widget.EditText"); check("it rests above the composer", low[3] <= int(re.findall(r"\d+", editor["bounds"])[1]))
    tap(editor); time.sleep(3); step("30-keyboard", 0); editor = next(n.attrib for n in nodes() if n.get("class") == "android.widget.EditText")
    check("it makes room for the keyboard", keyboard() and win()[3] <= int(re.findall(r"\d+", editor["bounds"])[1])); back()
    time.sleep(1); check("and goes back down", abs(win()[3] - low[3]) < 6)
    c = mid(win()); target = bounds(r"^context window") and (540, None)
    # Held over the target for a picture, then let go.
    composer_top = int(re.findall(r"\d+", next(n.attrib for n in nodes() if n.get("class") == "android.widget.EditText")["bounds"])[1])
    end = (540, composer_top - 150)
    worker = threading.Thread(target=gesture, args=(path(c, end, 12, hold=3), dev)); worker.start(); time.sleep(2.5); shot("31-target"); worker.join(); time.sleep(1.2); step("32-closed", 0)
    check("the target closes it", "shown=False" in state().replace("false", "False") and win() is None)
    sh("cmd", "uimode", "night", "yes"); time.sleep(4); back(); time.sleep(1); link(chat); time.sleep(4); step("40-dark-float")
    close = [n.attrib for n in nodes() if re.search(r"^close$", n.get("text", "") or n.get("content-desc", ""), re.I)]
    if close: tap(close[0]); time.sleep(1); check("the x closes it", win() is None)
    link("t3nitro://"); time.sleep(2)
    if not find(r"^projects$"): back(); time.sleep(1)
    sheet("41-dark-sheet"); tap(find(r"^shop$")); step("42-dark-shop"); sheet("43-dark-sheet-shop")
    print("alive", sh("pidof", PKG).strip() or "CRASHED")
finally:
    with open(OUT / "logcat.txt", "w") as file:
        subprocess.run(["adb", "logcat", "-d", "-v", "time"], stdout=file, timeout=60)
