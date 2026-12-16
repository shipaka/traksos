"""Exact Mini server-card UI on a disposable Android emulator, never a phone."""
import json
import os
import re
import subprocess
import struct
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from capture_android_ui import adb, back, bounds, hierarchy, narrow_tile_action, point, save, wait_for

PACKAGE = "ru.traksos.minidiagnostic"
COMPONENT = PACKAGE + "/.MainActivity"
READER = "Код в общей ТехБазе"
FIGURE = "Иллюстрация из ТехБазы"
KEY_LIKE = re.compile(rb"[a-fA-F0-9]{64}")

def owns_visible_home(root):
    return any(n.get("package")==PACKAGE and point(n) and
               "Войти" in (n.get("text"),n.get("content-desc")) for n in root.iter("node"))

def await_fresh_home(timeout=80):
    """No login input until a fresh hierarchy owns the visible Mini button."""
    deadline=time.monotonic()+timeout
    while time.monotonic()<deadline:
        try:
            root,_=hierarchy()
            # Some Android 35 builds omit focus fields from dumpsys window
            # even for a visible activity. The fresh UI tree is the gate.
            if owns_visible_home(root):
                return
        except (subprocess.SubprocessError,ET.ParseError):
            pass
        time.sleep(1)
    raise RuntimeError("Pilot Mini did not expose its own interactive start window")

def startup(evidence):
    adb("shell","input","keyevent","KEYCODE_WAKEUP")
    adb("shell","wm","dismiss-keyguard")
    adb("shell","am","force-stop",PACKAGE)
    errors=[]
    for attempt in range(2):
        try:
            out=adb("shell","am","start","-W","-n",COMPONENT,timeout=45).decode(errors="replace")
            if "Status: ok" not in out:
                raise RuntimeError("Activity manager did not report a successful Mini launch")
            await_fresh_home(timeout=48 if attempt==0 else 35)
            return
        except (subprocess.SubprocessError,RuntimeError) as err:
            errors.append(type(err).__name__)
    # This point is before the account key is typed. Export only a bounded crash
    # buffer and the focused component, never host files or subscription values.
    lines=["Launch errors: "+", ".join(errors)]
    for cmd in (("shell","dumpsys","activity","activities"),
                ("shell","dumpsys","window","displays"),
                ("logcat","-b","crash","-d","-t","70")):
        try:
            text=adb(*cmd,timeout=10).decode(errors="replace")
            if cmd[0]=="shell":
                fields=("mCurrentFocus", "mFocusedApp", "topResumedActivity", "mResumedActivity")
                text="\n".join(line.strip() for line in text.splitlines() if any(field in line for field in fields))
            lines.append(" ".join(cmd)+": "+(text[-12000:] or "(no matching fields)"))
        except subprocess.SubprocessError:
            lines.append("Unavailable emulator diagnostic: "+" ".join(cmd))
    (evidence/"startup-diagnostics.txt").write_text("\n".join(lines))
    raw=adb("exec-out","screencap","-p",timeout=10)
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        (evidence/"startup-window.png").write_bytes(raw)
    raise RuntimeError("Pilot Mini did not expose a fresh home; see startup diagnostics")

def reveal_reader(label, attempts=10):
    """Reveal a fully visible exact node, never swipe a foreign or stale screen."""
    for attempt in range(attempts):
        try:
            root,_=hierarchy()
        except (subprocess.SubprocessError,ET.ParseError):
            time.sleep(.5)
            continue
        if not any(n.get("package")==PACKAGE and n.get("text")==READER and point(n)
                   for n in root.iter("node")):
            time.sleep(.5)
            continue
        action=narrow_tile_action(root,label)
        if action and action[0]=="ready":
            return
        if action and attempt+1<attempts:
            _,x,y1,y2=action
            adb("shell","input","swipe",str(x),str(y1),str(x),str(y2),"650")
        time.sleep(.5)
    raise RuntimeError(f"Unable to reveal a complete Mini reader control: {label}")

def save_failure(root,evidence):
    """Only capture the known reader view. The login/IME is never exported."""
    try:
        # The fixture log contains only endpoint, test role and status.
        source=root/"requests.json"
        if source.is_file():
            (evidence/"requests-before-failure.json").write_bytes(source.read_bytes())
        tree,raw=hierarchy()
        if KEY_LIKE.search(raw) or any(
            n.get("password")=="true" or "inputmethod" in n.get("package","").lower()
            for n in tree.iter("node")):
            return
        if not any(n.get("package")==PACKAGE and n.get("text")==READER and point(n)
                   for n in tree.iter("node")):
            return
        png=adb("exec-out","screencap","-p",timeout=10)
        if png.startswith(b"\x89PNG\r\n\x1a\n"):
            (evidence/"reader-failure.png").write_bytes(png)
            (evidence/"reader-failure.xml").write_bytes(raw)
    except (OSError,ValueError,subprocess.SubprocessError,ET.ParseError):
        pass

# Colour pairs from the exact published vectors, not the Mini theme.
# Both the fill and its outline must be present BELOW the native heading.
GEAR_VECTOR=(bytes.fromhex("20354b"),bytes.fromhex("83b9d1"))
DOOR_VECTOR=(bytes.fromhex("28435b"),bytes.fromhex("7193ac"))

def vector_pixels(raw,region,palette):
    """Count sampled colours in ADB's raw RGBA/RGBX framebuffer."""
    if len(raw)<12:
        raise ValueError("Invalid framebuffer header")
    width,height,fmt=struct.unpack_from("<III",raw)
    if fmt not in (1,2) or not (1<=width<=4096 and 1<=height<=4096):
        raise ValueError("Unsupported screenshot pixel format")
    offset=len(raw)-width*height*4
    if offset not in (12,16):
        raise ValueError("Unexpected screenshot byte count")
    x1,y1,x2,y2=region
    if not (0<=x1<x2<=width and 0<=y1<y2<=height):
        raise ValueError("Invalid vector evidence region")
    hits=dict.fromkeys(palette,0)
    for y in range(y1,y2,3):
        for x in range(x1,x2,3):
            off=offset+4*(y*width+x)
            rgb=raw[off:off+3]
            if rgb in hits:
                hits[rgb]+=1
    return tuple(hits[colour] for colour in palette)

def reader_figure_region(tree):
    for viewport in tree.iter("node"):
        if (viewport.get("package")!=PACKAGE or viewport.get("class")!="android.widget.ScrollView"
                or viewport.get("scrollable")!="true" or not bounds(viewport)):
            continue
        left,top,right,bottom=bounds(viewport)
        for label in viewport.iter("node"):
            if label.get("package")!=PACKAGE or label.get("text")!=FIGURE or not bounds(label):
                continue
            x1,y1,x2,y2=bounds(label)
            if y1<top+8 or y2>=bottom-8:
                continue
            return (left+24,y2+12,right-24,min(bottom-8,y2+680)),(left,top,right,bottom)
    return None

def save_loaded(evidence,name,palette=GEAR_VECTOR):
    # The version header can be legitimately outside the viewport when the
    # illustration is fully visible. Prove a nonblank vector on that card.
    reveal_reader("Версия r1")
    save(evidence,name+"-version","Версия r1")
    reveal_reader(FIGURE)
    last=()
    for attempt in range(7):
        tree,_=hierarchy()
        observed=reader_figure_region(tree)
        if observed:
            region,view=observed
            if region[3]-region[1]>=220:
                last=vector_pixels(adb("exec-out","screencap",timeout=10),region,palette)
                if min(last)>=12:
                    save(evidence,name,FIGURE)
                    (evidence/(name+"-pixels.json")).write_text(json.dumps({"region":region,"counts":last}))
                    return
            elif attempt<6:
                left,top,right,bottom=view
                # A shallow swipe inside the parent view, not on the vector.
                x=left+(right-left)//2
                y=top+(bottom-top)//2
                step=(bottom-top)//7
                adb("shell","input","swipe",str(x),str(y+step),str(x),str(y),"560")
        time.sleep(.65)
    raise RuntimeError(f"No rendered server vector below Mini heading; sampled colours: {last}")

def locate(value, check=False):
    for direction in (0, 1, -1):
        for _ in range(1 if not direction else 8):
            try:
                root, _ = hierarchy()
            except (subprocess.SubprocessError,ET.ParseError):
                time.sleep(.8)
                continue
            for node in root.iter("node"):
                if node.get("package")!=PACKAGE:
                    continue
                text = node.get("text", "")
                desc = node.get("content-desc", "")
                pos = point(node)
                if value in (text, desc) and pos is not None:
                    if check:
                        parent = {child: p for p in root.iter("node") for child in p}
                        while node is not None and node.get("checkable") != "true":
                            hits = [n for n in node.iter("node") if n.get("checkable") == "true" and point(n)]
                            if len(hits) == 1:
                                node = hits[0]
                                break
                            node = parent.get(node)
                        if node is None or point(node) is None:
                            raise RuntimeError("Cannot locate the visible PowerShift confirmation")
                        pos = point(node)
                    return pos
            if direction:
                ports=[bounds(n) for n in root.iter("node") if n.get("package")==PACKAGE and n.get("scrollable")=="true"]
                ports=[box for box in ports if box is not None]
                if not ports:
                    time.sleep(.5)
                    continue
                left,top,right,bottom=max(ports,key=lambda b:(b[2]-b[0])*(b[3]-b[1]))
                cx=(left+right)//2
                upper,lower=top+(bottom-top)*3//10,top+(bottom-top)*7//10
                y1,y2=(lower,upper) if direction==1 else (upper,lower)
                adb("shell", "input", "swipe", str(cx), str(y1), str(cx), str(y2), "580")
                time.sleep(.35)
    raise RuntimeError(f"Exact pilot control not visible: {value}")

def tap(value, check=False):
    adb("shell", "input", "tap", *map(str, locate(value,check)))

def field(text, label):
    tap(label)
    adb("shell", "input", "keycombination", "113", "29")
    adb("shell", "input", "text", text.replace(" ", "%s"))
    back()

def account(key,evidence):
    startup(evidence)
    tap("Войти")
    tap("Ключ подписки")
    if not re.fullmatch(r"[a-f0-9]{64}",key):
        raise RuntimeError("Fixture key format")
    # Avoid recording the entered secret in hierarchy/screenshot evidence.
    try:
        adb("shell", "input", "text", key)
    except Exception:
        raise RuntimeError("Could not enter the ephemeral fixture key") from None
    back()
    tap("Войти по ключу")
    wait_for("Кабинет подключён")
    back()

def reader():
    for label in ("Справочники","По машине","Тягач / грузовик","Mercedes-Benz","Actros 4","Подробности кода из ТехБазы"):
        tap(label)
    wait_for(READER)

def main():
    devices=[s.split() for s in adb("devices").decode().splitlines()[1:] if s.strip()]
    if len(devices)!=1 or len(devices[0])<2 or devices[0][1]!="device" or not devices[0][0].startswith("emulator-"):
        raise RuntimeError("A fresh dedicated emulator is required")
    root=Path(os.environ["QA_MINI_NATIVE_DIR"])
    (root/"evidence").mkdir(exist_ok=True)
    evidence=root/"evidence"
    keys=json.loads((root/"keys.json").read_text())
    try:
        adb("shell","wm","size","1080x2340")
        adb("shell","wm","density","480")
        adb("shell","settings","put","system","font_scale","1.0")
        account(keys["master"],evidence)
        reader()
        tap("Сверены Actros 963 (MP4) и коробка 715",check=True)
        for token,label in (("A5","A5 · управление КПП"),("Y900","Y900 · исполнительный узел"),("B505","B505 · температура масла")):
            tap(label)
            save_loaded(evidence,"master-"+token)
            if token=="B505":
                reveal_reader("Подтверждённые характеристики")
                save(evidence,"master-B505-parameters","Подтверждённые характеристики","3 конт.")
        field("Actros  MP4","Модель из ТехБазы")
        field("A16","ЭБУ, например A16")
        field("40F0E3","Точный код")
        tap("Загрузить из ТехБазы")
        save_loaded(evidence,"master-fault-exact",DOOR_VECTOR)
        field("A99","ЭБУ, например A16")
        tap("Загрузить из ТехБазы")
        wait_for("Для выбранного запроса подробная карточка недоступна")
        save(evidence,"master-fault-wrong-ecu","Для выбранного запроса подробная карточка недоступна",forbidden=("Иллюстрация из ТехБазы",))
        adb("shell","pm","clear",PACKAGE)
        account(keys["driver"],evidence)
        reader()
        tap("Сверены Actros 963 (MP4) и коробка 715",check=True)
        tap("A5 · управление КПП")
        wait_for("Проверьте доступ мастера и действующую подписку")
        save(evidence,"driver-refused","Проверьте доступ мастера и действующую подписку",forbidden=("Иллюстрация из ТехБазы",))
        requests=json.loads((root/"requests.json").read_text())
        def has(role,status,suffix):
            return any(x["role"]==role and x["status"]==status and x["route"].endswith(suffix) for x in requests)
        for id in ("a5-tcm","y900-positioner","b505-oil-temperature"):
            assert has("master",200,id+"/r1") and has("master",200,id+"/r1/illustration")
        assert has("master",200,"/fault") and has("master",404,"/fault") and has("driver",403,"a5-tcm/r1")
        assert has("master",200,"/subscription") and has("driver",200,"/subscription")
        (evidence/"requests.json").write_text(json.dumps(requests,ensure_ascii=False))
    except Exception:
        save_failure(root,evidence)
        raise
    finally:
        try:
            adb("reverse","--remove","tcp:18443")
        except subprocess.SubprocessError:
            pass
        adb("shell","pm","clear",PACKAGE)

if __name__=="__main__":
    main()
