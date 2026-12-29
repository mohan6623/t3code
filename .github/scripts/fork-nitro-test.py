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
    swipe(800, 1500); step("11e-top", 0); check("scrolling back leaves the sheet open", find(r"^all projects$") and find(r"^show less$"))
    if find(r"^show less$"): tap(find(r"^show less$"))
    step("11f-less", 1.5); check("it shrank", find(r"^show \d+ more$"))
    check("machines are still there", find(r"^all environments$"))
    tap(find(r"^show \d+ more$")); step("11g-again", 1.5); check("it grows again", find(r"^show less$"))
    print("alive", sh("pidof", PKG).strip() or "CRASHED")
finally:
    with open(OUT / "logcat.txt", "w") as file:
        subprocess.run(["adb", "logcat", "-d", "-v", "time"], stdout=file, timeout=60)
