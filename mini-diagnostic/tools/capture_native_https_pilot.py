"""Exact Mini server-card UI on a disposable Android emulator, never a phone."""
import json
import os
import re
import subprocess
import struct
import time
import zlib
import xml.etree.ElementTree as ET
from pathlib import Path
from capture_android_ui import adb, back, bounds, hierarchy, narrow_tile_action, point, save, wait_for

PACKAGE = "ru.traksos.minidiagnostic"
COMPONENT = PACKAGE + "/.MainActivity"
READER = "Код в общей ТехБазе"
FIGURE = "Иллюстрация из ТехБазы"
ORIENTATIONS_EMPTY = "Для этой модели нет схем. Проверьте точное название и исполнение."
ORIENTATIONS_DENIED = "Проверьте доступ мастера и действующую подписку."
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

def fully_visible_orientation_status(tree,label):
    # A multiline status can be the last item at maximum scroll. The
    # large tile/figure gutter is not needed to prove readable status text.
    if label not in (ORIENTATIONS_EMPTY,ORIENTATIONS_DENIED):
        return False
    for viewport in tree.iter("node"):
        if (viewport.get("package")!=PACKAGE or viewport.get("resource-id")!="traksos_mini_shared_reader"
                or viewport.get("class")!="android.widget.ScrollView" or not bounds(viewport)):
            continue
        left,top,right,bottom=bounds(viewport)
        for node in viewport.iter("node"):
            if (node.get("package")==PACKAGE and node.get("class")=="android.widget.TextView"
                    and node.get("text")==label and bounds(node)):
                x1,y1,x2,y2=bounds(node)
                if left<=x1<x2<=right and top+8<=y1<y2<=bottom-8:
                    return True
    return False

def reveal_reader(label, attempts=10, *, top_first=False, down_from=()):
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
        if fully_visible_orientation_status(root,label):
            return
        action=narrow_tile_action(root,label)
        if action and action[0]=="ready":
            return
        if action and attempt+1<attempts:
            _,x,y1,y2=action
            # Keep the precise clipping correction for a visible label.
            # Offline invalidation can re-anchor the viewport at the form.
            # The status is *after* these editors, so switch from seeking up
            # to seeking down when they are already visible.
            if top_first:
                visible={value for n in root.iter("node") if n.get("package")==PACKAGE and point(n)
                         for value in (n.get("text"),n.get("content-desc")) if value}
                at_form=label==OFFLINE and bool(visible & {
                    "Марка из ТехБазы","Модель из ТехБазы","ЭБУ, например A16","Точный код"})
                if label not in visible and not at_form and not visible.intersection(down_from):
                    y1,y2=y2,y1
            adb("shell","input","swipe",str(x),str(y1),str(x),str(y2),"650")
        time.sleep(.5)
    raise RuntimeError(f"Unable to reveal a complete Mini reader control: {label}")

def save_failure(root,evidence,stem="reader-failure"):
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
            (evidence/(stem+".png")).write_bytes(png)
            (evidence/(stem+".xml")).write_bytes(raw)
    except (OSError,ValueError,subprocess.SubprocessError,ET.ParseError):
        pass

# Colour pairs from the exact published vectors, not the Mini theme.
# Both the fill and its outline must be present BELOW the native heading.
GEAR_VECTOR=(bytes.fromhex("20354b"),bytes.fromhex("83b9d1"))
DOOR_VECTOR=(bytes.fromhex("28435b"),bytes.fromhex("7193ac"))
IVECO_VECTOR=(bytes.fromhex("173447"),bytes.fromhex("aecde0"))
VOLVO_KA_VECTOR=(bytes.fromhex("294559"),bytes.fromhex("1a3043"))
FORD_FMAX_CAB_VECTOR=(bytes.fromhex("e1e9ed"),bytes.fromhex("f8e9cf"))
FORD_FLINE_F19_VECTOR=(bytes.fromhex("101b29"),bytes.fromhex("ffca70"))
FORD_FLINE_F19_CASES=(
    ("Малый блок предохранителей · 3","ford-fline-electrical-wiper-motor","F-LINE · Мотор стеклоочистителей","20 А"),
    ("Большой блок предохранителей · 41","ford-fline-electrical-air-conditioner-control","F-LINE · Компоненты кондиционера","5 А"),
)

PNG=b"\x89PNG\r\n\x1a\n"
OFFLINE="Нет сети. Полная карточка и схема скрыты; доступна краткая расшифровка в справочнике."

def paeth(a,b,c):
    p=a+b-c
    da,db,dc=abs(p-a),abs(p-b),abs(p-c)
    return a if da<=db and da<=dc else b if db<=dc else c

def vector_pixels(png,region,palette):
    """Sample exact RGB values in the saved Android screenshot, not a second capture."""
    if not png.startswith(PNG):
        raise ValueError("Invalid Android PNG signature")
    pos=8
    width=height=channels=0
    data=[]
    done=False
    while pos+12<=len(png):
        size,kind=struct.unpack_from(">I4s",png,pos)
        stop=pos+8+size
        if stop+4>len(png):
            raise ValueError("Truncated Android PNG chunk")
        payload=png[pos+8:stop]
        if zlib.crc32(payload,zlib.crc32(kind))!=struct.unpack_from(">I",png,stop)[0]:
            raise ValueError("Corrupt Android PNG chunk")
        if kind==b"IHDR":
            if pos!=8 or size!=13:
                raise ValueError("Invalid Android PNG header")
            width,height,depth,colour,method,filtering,interlace=struct.unpack(">IIBBBBB",payload)
            if depth!=8 or colour not in (2,6) or any((method,filtering,interlace)) or not (1<=width<=4096 and 1<=height<=4096):
                raise ValueError("Unsupported Android PNG format")
            channels=3 if colour==2 else 4
        elif kind==b"IDAT" and channels:
            data.append(payload)
        elif kind==b"IEND" and size==0:
            done=True
            break
        pos=stop+4
    if not done or not data:
        raise ValueError("Incomplete Android PNG")
    x1,y1,x2,y2=region
    if not(0<=x1<x2<=width and 0<=y1<y2<=height):
        raise ValueError("Invalid vector evidence region")
    stride=width*channels
    expected=(stride+1)*height
    decoder=zlib.decompressobj()
    try:
        raw=decoder.decompress(b"".join(data),expected+1)
    except zlib.error as exc:
        raise ValueError("Invalid Android PNG compression") from exc
    if len(raw)!=expected or not decoder.eof or decoder.unused_data or decoder.unconsumed_tail:
        raise ValueError("Unexpected Android PNG pixel count")
    prior=bytearray(stride)
    hits=dict.fromkeys(palette,0)
    for y in range(y2):
        start=y*(stride+1)
        mode=raw[start]
        row=bytearray(raw[start+1:start+1+stride])
        if mode==1:
            for i in range(channels,stride):
                row[i]=(row[i]+row[i-channels])&255
        elif mode==2:
            row=bytearray((a+b)&255 for a,b in zip(row,prior))
        elif mode==3:
            for i in range(stride):
                row[i]=(row[i]+(((row[i-channels] if i>=channels else 0)+prior[i])//2))&255
        elif mode==4:
            for i in range(stride):
                left=row[i-channels] if i>=channels else 0
                above_left=prior[i-channels] if i>=channels else 0
                row[i]=(row[i]+paeth(left,prior[i],above_left))&255
        elif mode!=0:
            raise ValueError("Unsupported Android PNG row filter")
        if y>=y1:
            for x in range(x1,x2):
                off=x*channels
                rgb=bytes(row[off:off+3])
                if rgb in hits and (channels==3 or row[off+3]==255):
                    hits[rgb]+=1
        prior=row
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

def save_loaded(evidence,name,palette=GEAR_VECTOR,*,version_from_below=False):
    # The version header can be legitimately outside the viewport when the
    # illustration is fully visible. Prove a nonblank vector on that card.
    if version_from_below:
        # The second orientation may preserve the lower position of the
        # first. Once controls above the card appear, continue toward it.
        reveal_reader("Версия r1",top_first=True,down_from=(
            "К списку схем","Найти схемы по модели","Схемы без кода","Модель из ТехБазы"))
    else:
        reveal_reader("Версия r1")
    save(evidence,name+"-version","Версия r1")
    reveal_reader(FIGURE)
    last=()
    for attempt in range(7):
        tree,xml=hierarchy()
        observed=reader_figure_region(tree)
        if observed:
            region,view=observed
            if region[3]-region[1]>=220:
                png=adb("exec-out","screencap","-p",timeout=10)
                try:
                    last=vector_pixels(png,region,palette)
                except ValueError as exc:
                    last=(str(exc),)
                else:
                    if min(last)>=108:
                        if KEY_LIKE.search(xml) or any(n.get("password")=="true" or
                            "inputmethod" in n.get("package","").lower() for n in tree.iter("node")):
                            raise RuntimeError("Unsafe screenshot evidence context")
                        (evidence/(name+".png")).write_bytes(png)
                        (evidence/(name+".xml")).write_bytes(xml)
                        (evidence/(name+"-pixels.json")).write_text(json.dumps({"region":region,"counts":last}))
                        return
            if attempt<6 and region[3]==view[3]-8 and region[3]-region[1]<450:
                left,top,right,bottom=view
                # A partially visible vector may show its background without
                # the identifying second colour. Scroll the owning Compose
                # view along its left gutter; do not swipe the nested WebView.
                x=left+max(8,(right-left)//32)
                y=top+(bottom-top)//2
                step=(bottom-top)//7
                adb("shell","input","swipe",str(x),str(y+step),str(x),str(y),"560")
        time.sleep(.65)
    raise RuntimeError(f"No rendered server vector below Mini heading; sampled colours: {last}")

def owns_reader(tree):
    return any(n.get("package")==PACKAGE and n.get("text")==READER and point(n)
               for n in tree.iter("node"))

def ime_is_visible(tree, input_method_dump=""):
    if any("inputmethod" in n.get("package","").lower() and point(n) for n in tree.iter("node")):
        return True
    return bool(re.search(r"\b(?:mInputShown|mIsInputViewShown)=true\b",input_method_dump))

READER_FIELDS={"Марка из ТехБазы":"make","Модель из ТехБазы":"model","ЭБУ, например A16":"ecu","Точный код":"code"}


def guarded_reader_edit(label,expected=None,timeout=18):
    """Use a named, focused editor in the current Mini reader, never the IME."""
    deadline=time.monotonic()+timeout
    while time.monotonic()<deadline:
        try:
            tree,_=hierarchy()
        except (subprocess.SubprocessError,ET.ParseError):
            time.sleep(.4)
            continue
        editor=visible_editor_node(tree,label)
        if editor is not None and editor.get("focused")=="true" and (
                expected is None or editor.get("text")==expected):
            return tree
        time.sleep(.4)
    raise RuntimeError("The Mini reader did not confirm the requested editor focus and exact value")


def focus_snapshot(tree,label,stage):
    """Allowlisted structure only; deliberately no input values or raw dumps."""
    owner=owns_reader(tree)
    fields={}
    for key,name in READER_FIELDS.items():
        editor=visible_editor_node(tree,key)
        fields[name]={"visible":editor is not None,"focused":editor is not None and editor.get("focused")=="true",
                      "bounds":list(bounds(editor)) if editor is not None else None}
    return {"field":READER_FIELDS[label],"stage":stage,"readerVisible":owner,
            "taggedViewportVisible":any(n.get("package")==PACKAGE and n.get("resource-id")==READER_PORT_TAG and point(n)
                                      for n in tree.iter("node")),
            "keyboardInUiTree":ime_is_visible(tree),"editors":fields,
            "focusedMiniEditCount":sum(n.get("package")==PACKAGE and n.get("class")=="android.widget.EditText"
                    and n.get("focused")=="true" for n in tree.iter("node"))}


def record_focus(evidence,label,stage,tree=None):
    if evidence is None:
        return
    try:
        if tree is None:
            tree,_=hierarchy()
        row=focus_snapshot(tree,label,stage)
    except (subprocess.SubprocessError,ET.ParseError):
        row={"field":READER_FIELDS[label],"stage":stage,"hierarchyAvailable":False}
    with (evidence/"reader-focus.jsonl").open("a",encoding="utf-8") as fp:
        fp.write(json.dumps(row,ensure_ascii=False)+"\n")
    if stage=="before-tap" and tree is not None and owns_reader(tree):
        return reader_viewport(tree)


def reader_viewport(tree):
    """Bounds of the single Mini form, independent of the list's scroll offset."""
    ports=[n for n in tree.iter("node") if n.get("package")==PACKAGE
           and n.get("resource-id")==READER_PORT_TAG and n.get("class")=="android.widget.ScrollView"]
    return bounds(ports[0]) if len(ports)==1 else None


def reader_resized_for_input(before,tree,label):
    # On this fixed portrait emulator Android can keep the keyboard out of
    # the accessibility dump. Compare the same form before/after editor focus.
    now=reader_viewport(tree)
    if not before or not now or now[0]!=before[0] or now[2]!=before[2]:
        return False
    editor=visible_editor_node(tree,label)
    height=before[3]-before[1]
    return (editor is not None and editor.get("focused")=="true" and
            height>0 and 4*(before[3]-now[3])>=height)


def restore_reader_after_edit(before,tree,label,ime_dump):
    # A title can be present as clipped text while the IME is animating.
    # Never leave the form with a second Back or tap an obscured control.
    if ime_is_visible(tree,ime_dump) or reader_resized_for_input(before,tree,label):
        back()
    for attempt in range(5):
        current,_=wait_for(READER)
        port=reader_viewport(current)
        if owns_reader(current) and not ime_is_visible(current) and (
                not before or (port and port[0]==before[0] and port[2]==before[2]
                               and port[3]>=before[3]-8)):
            return
        if attempt<4:
            time.sleep(.4)
    raise RuntimeError("Mini did not restore the full material reader after diagnostic input")


def visible_editor_target(tree,label):
    n=visible_editor_node(tree,label)
    return point(n) if n is not None else None


READER_TAG_PREFIX="traksos_mini_shared_"
READER_PORT_TAG=READER_TAG_PREFIX+"reader"


def editor_is_usable(node):
    return (node.get("package")==PACKAGE and node.get("class")=="android.widget.EditText" and
            node.get("enabled")=="true" and node.get("clickable")=="true" and
            node.get("focusable")=="true" and node.get("password")!="true" and point(node) is not None)


def tagged_reader_editor(tree,label):
    """Require the requested editor inside the exact, visible Mini reader viewport."""
    key=READER_FIELDS.get(label)
    if not key:
        return None
    own=[n for n in tree.iter("node") if n.get("package")==PACKAGE]
    ports=[n for n in own if n.get("resource-id")==READER_PORT_TAG]
    fields=[n for n in own if n.get("resource-id")==READER_TAG_PREFIX+key]
    if len(ports)!=1 or len(fields)!=1:
        return None
    port,node=ports[0],fields[0]
    if (port.get("class")!="android.widget.ScrollView" or port.get("scrollable")!="true" or
            not bounds(port) or not any(n is node for n in port.iter("node")) or not editor_is_usable(node)):
        return None
    left,top,right,bottom=bounds(port)
    x,y=point(node)
    return node if left+4<=x<=right-4 and top+8<=y<=bottom-8 else None


def visible_editor_node(tree,label):
    """Pick a unique real editor, not the floating label on its outline."""
    if any(n.get("package")==PACKAGE and n.get("resource-id","").startswith(READER_TAG_PREFIX)
           for n in tree.iter("node")):
        # Never fall back to a positional label when a tagged viewport or field
        # is ambiguous, off-screen or from a different window.
        return tagged_reader_editor(tree,label)
    if not owns_reader(tree):
        return None
    ports=[n for n in tree.iter("node") if n.get("package")==PACKAGE and
           n.get("class")=="android.widget.ScrollView" and n.get("scrollable")=="true" and bounds(n)]
    if not ports:
        return None
    def area(n):
        l,t,r,b=bounds(n)
        return (r-l)*(b-t)
    port=max(ports,key=area)
    l,t,r,b=bounds(port)
    labels=[n for n in port.iter("node") if n.get("package")==PACKAGE and
            label in (n.get("text"),n.get("content-desc")) and point(n)]
    if len(labels)!=1:
        return None
    x,y=point(labels[0])
    candidates=[]
    for n in port.iter("node"):
        if (n.get("package")!=PACKAGE or n.get("class")!="android.widget.EditText" or
                n.get("enabled")!="true" or n.get("clickable")!="true" or
                n.get("focusable")!="true" or n.get("password")=="true" or not bounds(n)):
            continue
        nl,nt,nr,nb=bounds(n)
        tx,ty=point(n)
        # A floating label may overlap the editor's top border but its
        # centre must belong to that same editor. Keep the tap inside the
        # visible scroll viewport, not under a fixed header or keyboard.
        if nl<=x<=nr and nt<=y<=nb and l+4<=tx<=r-4 and t+8<=ty<=b-8:
            candidates.append(n)
    return candidates[0] if len(candidates)==1 else None

def locate(value, check=False, reader_only=False, top_first=False, editable=False):
    for direction in ((0,-1,1) if top_first else (0,1,-1)):
        for _ in range(1 if not direction else 8):
            try:
                root, _ = hierarchy()
            except (subprocess.SubprocessError,ET.ParseError):
                time.sleep(.8)
                continue
            if reader_only and not owns_reader(root) and not (editable and tagged_reader_editor(root,value) is not None):
                time.sleep(.35)
                continue
            if editable:
                target=visible_editor_target(root,value)
                if target:
                    return target
            for node in (() if editable else root.iter("node")):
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
                # Stay outside the inset WebView so the Compose form owns the swipe.
                cx=left+max(8,(right-left)//32) if reader_only else (left+right)//2
                upper,lower=top+(bottom-top)*3//10,top+(bottom-top)*7//10
                y1,y2=(lower,upper) if direction==1 else (upper,lower)
                adb("shell", "input", "swipe", str(cx), str(y1), str(cx), str(y2), "580")
                time.sleep(.35)
    raise RuntimeError(f"Exact pilot control not visible: {value}")

def tap(value, check=False):
    adb("shell", "input", "tap", *map(str, locate(value,check)))

def live_fault_action(tree):
    """The label remains enabled in UIAutomator when its Compose button is disabled."""
    ports=[n for n in tree.iter("node") if n.get("package")==PACKAGE and
           n.get("resource-id")==READER_PORT_TAG and n.get("class")=="android.widget.ScrollView" and bounds(n)]
    if len(ports)!=1:
        return None
    port=ports[0];left,top,right,bottom=bounds(port)
    candidates=[]
    for n in port.iter("node"):
        if (n.get("package")!=PACKAGE or n.get("class") not in ("android.widget.Button","android.view.View") or n.get("enabled")!="true"
                or n.get("clickable")!="true" or not bounds(n)):
            continue
        x1,y1,x2,y2=bounds(n)
        if not(left<=x1<x2<=right and top+8<=y1<y2<=bottom-8):
            continue
        matches=sum(child.get("package")==PACKAGE and child.get("text")=="Загрузить из ТехБазы" and
                    point(child) is not None for child in n.iter("node"))
        if matches==1:
            candidates.append(point(n))
    return candidates[0] if len(candidates)==1 else None

def tap_live_fault_action(attempts=15):
    reveal_reader("Загрузить из ТехБазы")
    previous=None
    for attempt in range(attempts):
        try:
            tree,_=hierarchy()
            target=live_fault_action(tree)
        except (subprocess.SubprocessError,ET.ParseError):
            target=None
        if target and target==previous:
            adb("shell","input","tap",*map(str,target))
            return
        previous=target
        if attempt+1<attempts:
            time.sleep(.8)
    raise RuntimeError("The Android reader did not expose a stable enabled server lookup; no material request was attempted")

def orientation_target(tree, tag):
    """Tap only the enabled tagged button within the native reader viewport."""
    if not owns_reader(tree):
        return None
    ports=[n for n in tree.iter("node") if n.get("package")==PACKAGE and
           n.get("resource-id")=="traksos_mini_shared_reader" and n.get("class")=="android.widget.ScrollView" and bounds(n)]
    if len(ports)!=1:
        return None
    port=ports[0];left,top,right,bottom=bounds(port)
    buttons=[n for n in port.iter("node") if n.get("package")==PACKAGE and n.get("resource-id")==tag and bounds(n)]
    if len(buttons)!=1:
        return None
    n=buttons[0]
    x1,y1,x2,y2=bounds(n)
    if n.get("enabled")=="true" and n.get("clickable")=="true" and left<=x1<x2<=right and top+8<=y1<y2<=bottom-8:
        return point(n)
    return None

def tap_orientation(tag,label):
    # Scroll to the exact label; then wait for its parent control to settle
    # and become enabled (not the paint-only TextView during reconnect).
    reveal_reader(label)
    last=None
    for _ in range(8):
        try:
            tree,_=hierarchy()
        except (subprocess.SubprocessError,ET.ParseError):
            last=None
            time.sleep(.4)
            continue
        target=orientation_target(tree,tag)
        if target and target==last:
            adb("shell","input","tap",*map(str,target))
            return
        last=target
        time.sleep(.4)
    raise RuntimeError(f"Exact enabled Mini orientation control not visible: {label}")

MAKE_EDITOR="Марка из ТехБазы"
MODEL_EDITOR="Модель из ТехБазы"

def guarded_vehicle_pair(make,model):
    # The keyboard can change the previous field while the next editor is
    # taking focus. Check both raw values, not just the current editor.
    for label,expected in ((MAKE_EDITOR,make),(MODEL_EDITOR,model)):
        locate(label,reader_only=True,top_first=True,editable=True)
        tree,_=hierarchy()
        node=visible_editor_node(tree,label)
        if node is None or node.get("text")!=expected:
            raise RuntimeError(f"Exact Mini vehicle pair changed before the request: {READER_FIELDS[label]}")

def model_focus_action(tree,make,pos):
    maker=visible_editor_node(tree,MAKE_EDITOR)
    model=visible_editor_node(tree,MODEL_EDITOR)
    if maker is None or maker.get("text")!=make or model is None:
        raise RuntimeError("The exact make and model editors must be visible before advancing focus")
    if maker.get("focused")=="true":
        # A visible model control can still lie under the software IME.
        # Move focus from the confirmed previous editor without touching it.
        return ("keyevent","KEYCODE_TAB")
    return ("tap",*map(str,pos))

def field(text,label,evidence=None,*,from_make=None):
    pos=locate(label,reader_only=True,top_first=True,editable=True)
    before_port=record_focus(evidence,label,"before-tap")
    if from_make is not None:
        if label!=MODEL_EDITOR:
            raise RuntimeError("Next-field focus is only valid for the model editor")
        before,_=hierarchy()
        adb("shell","input",*model_focus_action(before,from_make,pos))
    else:
        adb("shell","input","tap",*map(str,pos))
    try:
        tree=guarded_reader_edit(label,timeout=6)
        record_focus(evidence,label,"tap-focused",tree)
    except RuntimeError as err:
        # One bounded recovery, only inside the same visible reader. If the
        # old model (or ECU) still has focus, use the normal next-field action.
        try:
            current,_=hierarchy()
        except (subprocess.SubprocessError,ET.ParseError):
            record_focus(evidence,label,"tap-unconfirmed")
            raise err from None
        record_focus(evidence,label,"tap-unconfirmed",current)
        target=visible_editor_target(current,label)
        if target is None:
            raise err
        order=list(READER_FIELDS)
        index=order.index(label)
        prior=visible_editor_node(current,order[index-1]) if index else None
        if prior is not None and prior.get("focused")=="true":
            adb("shell","input","keyevent","KEYCODE_TAB")
        else:
            adb("shell","input","tap",*map(str,target))
        try:
            tree=guarded_reader_edit(label)
        except RuntimeError:
            record_focus(evidence,label,"recovery-unconfirmed")
            raise
        record_focus(evidence,label,"recovery-focused",tree)
    editor=visible_editor_node(tree,label)
    if editor is None or editor.get("focused")!="true":
        raise RuntimeError("The Mini reader lost the requested editor before replacement")
    current=editor.get("text") or ""
    if current!=text:
        if current:
            if len(current)>64:
                raise RuntimeError("Unexpected editor value length in Mini reader")
            # Refocusing a Compose field does not reliably honor Ctrl+A.
            # Use ordinary end/delete events and verify clearing before input.
            adb("shell","input","keyevent","KEYCODE_MOVE_END")
            adb("shell","input","keyevent",*(["KEYCODE_DEL"]*len(current)))
            try:
                tree=guarded_reader_edit(label,"",timeout=6)
            except RuntimeError:
                record_focus(evidence,label,"clear-unconfirmed")
                raise
            record_focus(evidence,label,"clear-confirmed",tree)
        if text:
            adb("shell","input","text",text.replace(" ","%s"))
    try:
        tree=guarded_reader_edit(label,text)
    except RuntimeError:
        record_focus(evidence,label,"value-unconfirmed")
        raise
    record_focus(evidence,label,"value-confirmed",tree)
    try:
        # Keep only presence bits; never export the input-method service dump.
        ime_dump=adb("shell","dumpsys","input_method",timeout=8).decode(errors="replace")
    except subprocess.SubprocessError:
        ime_dump=""
    restore_reader_after_edit(before_port,tree,label,ime_dump)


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

def reader(make="Mercedes-Benz", family="Actros 4"):
    for label in ("Справочники","По машине","Тягач / грузовик",make,family,"Подробности кода из ТехБазы"):
        tap(label)
    wait_for(READER)

TREE_ENTRY="Структура ТехБазы · онлайн"
DTC_ENTRY="Поиск по SPN/FMI или коду · онлайн"
DTC_SCREEN="Поиск кодов ТехБазы"
CATALOG_SUBMIT="Найти в ТехБазе"
CATALOG_OFFLINE_COPY="Нет сети. Подробные карточки ТехБазы доступны при подключении."
DENIED="Проверьте доступ мастера и действующую подписку."

def catalog_editor_candidate(tree, tag):
    if not any(n.get("package")==PACKAGE and n.get("text")==DTC_SCREEN and point(n)
               for n in tree.iter("node")):
        return None
    ports=[n for n in tree.iter("node") if n.get("package")==PACKAGE and
           n.get("resource-id")=="traksos_mini_dtc_catalog" and bounds(n)]
    if len(ports)!=1:
        return None
    nodes=[n for n in ports[0].iter("node") if n.get("package")==PACKAGE and
           n.get("resource-id")==tag]
    if len(nodes)!=1:
        return None
    n=nodes[0]
    if (n.get("class")!="android.widget.EditText" or n.get("enabled")!="true"
            or n.get("password")=="true" or not bounds(n)):
        return None
    return (n,bounds(ports[0]))

def catalog_editor(tree, tag):
    candidate=catalog_editor_candidate(tree,tag)
    if candidate is None:
        return None
    n,(left,top,right,bottom)=candidate
    x1,y1,x2,y2=bounds(n)
    return n if left<=x1<x2<=right and top<=y1<y2<=bottom else None


def catalog_clipped_readback(tree,tag,raw):
    # A validation message can extend the editor slightly below the IME-
    # reduced viewport. This is only permission to close the keyboard once,
    # never proof of a successful (fully visible) readback.
    candidate=catalog_editor_candidate(tree,tag)
    if candidate is None:
        return False
    n,(left,top,right,bottom)=candidate
    x1,y1,x2,y2=bounds(n)
    return (n.get("focused")=="true" and n.get("text")==raw and
            left<=x1<x2<=right and top<=y1<point(n)[1]<bottom<y2)

def catalog_port(tree):
    ports=[bounds(n) for n in tree.iter("node") if n.get("package")==PACKAGE and
           n.get("resource-id")=="traksos_mini_dtc_catalog" and bounds(n)]
    return ports[0] if len(ports)==1 else None

def catalog_observation(tree,tag,raw):
    # Geometry and comparisons only: neither the XML nor any text from the device.
    fields=[(bounds(n),n.get("focused")=="true",len(n.get("text","")),n.get("text")==raw)
            for n in tree.iter("node") if n.get("package")==PACKAGE and n.get("resource-id")==tag]
    return (catalog_port(tree),ime_is_visible(tree),fields)

def focus_catalog_editor(tag, *, remember_port=None):
    # Reacquire the exact enabled field after each layout change. Keep the
    # full, pre-keyboard viewport for the final SPN/FMI check.
    wait_for(DTC_SCREEN)
    previous=tapped=None
    since_tap=taps=0
    dismissed=False
    observations=[]
    for _ in range(16):
        try:
            tree,_=hierarchy()
            node=catalog_editor(tree,tag)
        except (subprocess.SubprocessError, ET.ParseError):
            previous=None
            time.sleep(.35)
            continue
        box=bounds(node) if node is not None else None
        focused=node is not None and node.get("focused")=="true"
        observations.append((box,focused))
        if node is None and taps and not dismissed:
            # A resized dialog can clip the focused editor. Hide only a proven
            # open IME, then demand the same fully visible, focused field again.
            editing=[n for n in tree.iter("node") if n.get("package")==PACKAGE and
                     n.get("focused")=="true" and n.get("class")=="android.widget.EditText"]
            if len(editing)==1 and editing[0].get("resource-id")==tag and ime_is_visible(
                    tree,adb("shell","dumpsys","input_method",timeout=8).decode(errors="replace")):
                back()
                dismissed=True
        if node is not None and re.fullmatch(r"[0-9]+",node.get("text","")):
            raise RuntimeError("Expected an empty catalog test field")
        if box and not taps and remember_port:
            remember_port(catalog_port(tree))
        if focused:
            return node
        retry=taps==1 and (box!=tapped or since_tap>=4)
        if box and box==previous and (not taps or retry) and not ime_is_visible(tree):
            left,top,right,bottom=box
            # Centre short fields. Aim above the supporting text on tall fields.
            height=bottom-top
            y=top+min(height//2,max(40,height*2//5))
            adb("shell","input","tap",str((left+right)//2),str(y))
            tapped=box
            taps+=1
            since_tap=0
            previous=None
        else:
            previous=box
            if taps:
                since_tap+=1
        time.sleep(.35)
    raise RuntimeError("No focus on the exact native catalog editor: "+tag+
                       " (tap count: "+str(taps)+", bounds/focus: "+repr(observations)+")")

def catalog_focus(tag):
    ports=[]
    focus_catalog_editor(tag,remember_port=ports.append)
    return ports[-1] if ports else None

def catalog_restore(tree,tag,raw,before=None):
    # One Back only for an open keyboard. Do not exit the dialog if Android
    # kept its hardware keyboard active and no IME window is showing.
    def ime(t):
        return ime_is_visible(t,adb("shell","dumpsys","input_method",timeout=8).decode(errors="replace"))
    viewport=catalog_port(tree)
    if ime(tree) or (before and viewport and viewport[3]<before[3]-8):
        back()
    states=[]
    for _ in range(6):
        tree,_=wait_for(DTC_SCREEN)
        node=catalog_editor(tree,tag)
        port=catalog_port(tree)
        # InputMethodManager can retain mInputShown for a focused editor.
        # The actual Compose viewport must have returned to its pre-edit size.
        restored=port and (not before or (port[:3]==before[:3] and port[3]>=before[3]-8))
        exact=node is not None and node.get("text")==raw
        states.append(catalog_observation(tree,tag,raw))
        if exact and restored and not ime_is_visible(tree):
            return
        time.sleep(.35)
    raise RuntimeError(f"Catalog field did not survive keyboard dismissal: {tag} {before} {states}")

def catalog_digits(tag, raw, *, advance=False, full_port=None):
    if tag not in ("traksos_mini_dtc_query","traksos_mini_dtc_fmi"):
        raise RuntimeError("Unknown native catalog field")
    fixture_overflow=tag=="traksos_mini_dtc_query" and raw=="5242860"
    fixture_scroll=tag=="traksos_mini_dtc_query" and raw=="QA-SCROLL-R1"
    if not re.fullmatch(r"[0-9]{1,6}",raw) and not fixture_overflow and not fixture_scroll:
        raise RuntimeError("Only fixture digits belong in this diagnostic input")
    if advance and tag!="traksos_mini_dtc_query":
        raise RuntimeError("Only SPN can advance to FMI")
    before=catalog_focus(tag)
    adb("shell","input","text",raw)
    readback=[]
    keyboard_dismissed=False
    for attempt in range(8):
        tree,_=hierarchy()
        node=catalog_editor(tree,tag)
        if node is not None and node.get("text")==raw:
            if advance:
                # Stay in the same form. Never type the next value here:
                # catalog_focus has to prove focus on the FMI tag independently.
                if node.get("focused")!="true" or not before:
                    raise RuntimeError("SPN no longer focused before Tab")
                adb("shell","input","keyevent","KEYCODE_TAB")
                return before
            if not keyboard_dismissed:
                catalog_restore(tree,tag,raw,full_port or before)
            return
        if not advance and not keyboard_dismissed:
            # A partially visible value is never success. After Tab the form
            # can shrink enough to hide FMI entirely; use its full-size port.
            clipped=catalog_clipped_readback(tree,tag,raw)
            if clipped or (full_port and attempt==3 and catalog_port(tree)):
                if full_port or before:
                    catalog_restore(tree,tag,raw,full_port or before)
                    return
                back()
                wait_for(DTC_SCREEN)
                keyboard_dismissed=True
        # Diagnostic only: a clipped or unfocused exact test-tagged field
        # differs from text truncation. Never use these observations to type.
        candidates=[n for n in tree.iter("node") if n.get("package")==PACKAGE and
                    n.get("resource-id")==tag and n.get("class")=="android.widget.EditText"]
        ports=[bounds(n) for n in tree.iter("node") if n.get("package")==PACKAGE and
               n.get("resource-id")=="traksos_mini_dtc_catalog"]
        def observed(n):
            value=n.get("text","")
            return {"bounds":bounds(n),"focused":n.get("focused")=="true",
                    "enabled":n.get("enabled")=="true","length":len(value),
                    "digits_only":bool(re.fullmatch(r"[0-9]+",value)),
                    "nonempty_prefix":bool(value) and raw.startswith(value),
                    "exact":value==raw}
        readback.append({"visible":node is not None,"count":len(candidates),
                         "ports":ports[:3],"fields":[observed(n) for n in candidates[:3]]})
        time.sleep(.35)
    raise RuntimeError("Expected exact diagnostic digits were not visible: "+tag+
                       " (expected length: "+str(len(raw))+", observations: "+repr(readback)+")")

def catalog_pair(spn,fmi):
    port=catalog_digits("traksos_mini_dtc_query",spn,advance=True)
    catalog_digits("traksos_mini_dtc_fmi",fmi,full_port=port)
    tree,_=wait_for(DTC_SCREEN)
    for tag,raw in (("traksos_mini_dtc_query",spn),("traksos_mini_dtc_fmi",fmi)):
        n=catalog_editor(tree,tag)
        if n is None or n.get("text")!=raw:
            raise RuntimeError("Catalog pair lost an exact value: "+tag)

def open_catalog_tree():
    for label in ("Справочники",TREE_ENTRY):
        tap(label)
    wait_for("ТехБаза · Тип техники")

def open_catalog_dtc():
    for label in ("База ошибок",DTC_ENTRY):
        tap(label)
    wait_for(DTC_SCREEN)

def reveal_catalog_result(label, *, forbidden=(), attempts=12):
    """Reveal only an already requested synthetic result in its own viewport."""
    for attempt in range(attempts):
        try:
            tree,raw=hierarchy()
        except (subprocess.SubprocessError,ET.ParseError):
            time.sleep(.5)
            continue
        headings=[n for n in tree.iter("node") if n.get("package")==PACKAGE and
                  n.get("text")==DTC_SCREEN and point(n)]
        ports=[n for n in tree.iter("node") if n.get("package")==PACKAGE and
               n.get("resource-id")=="traksos_mini_dtc_catalog" and
               n.get("class")=="android.widget.ScrollView" and bounds(n)]
        if len(headings)!=1 or len(ports)!=1:
            time.sleep(.5)
            continue
        port=ports[0]
        left,top,right,bottom=bounds(port)
        nodes=[n for n in port.iter("node") if n.get("package")==PACKAGE and point(n)]
        if any(value in n.get("text","") or value in n.get("content-desc","")
               for value in forbidden for n in nodes):
            raise RuntimeError("Forbidden synthetic catalog result appeared")
        matches=[n for n in nodes if n.get("text")==label]
        if len(matches)==1:
            x1,y1,x2,y2=bounds(matches[0])
            if left<=x1<x2<=right and top+8<=y1<y2<=bottom-8:
                return tree,raw
        # The catalog form precedes its results. Do not tap or repeat the
        # submitted request; only scroll the exact owned viewport. A small
        # correction preserves more of the form when a result enters view.
        if port.get("scrollable")=="true" and len(matches)<=1 and attempt+1<attempts:
            span=bottom-top
            x=left+max(8,(right-left)//32)
            middle=top+span//2
            step=span//5
            reverse=bool(matches and bounds(matches[0])[1]<top+8)
            start,stop=(middle-step//2,middle+step//2) if reverse else (middle+step//2,middle-step//2)
            adb("shell","input","swipe",str(x),str(start),str(x),str(stop),"580")
        time.sleep(.5)
    raise RuntimeError("Exact synthetic catalog result not fully visible: "+label)


def catalog_reselected_inputs(attempts=8):
    """Prove that reselecting the already chosen format preserved both editors."""
    expected=(("traksos_mini_dtc_query","524286"),("traksos_mini_dtc_fmi","17"))
    for _ in range(attempts):
        try:
            tree,raw=hierarchy()
        except (subprocess.SubprocessError,ET.ParseError):
            time.sleep(.5)
            continue
        nodes=[catalog_editor(tree,tag) for tag,_ in expected]
        if all(n is not None and n.get("text")==value for n,(_,value) in zip(nodes,expected)):
            return tree,raw
        time.sleep(.5)
    raise RuntimeError("The reselected catalog did not preserve both exact visible inputs")


def open_scroll_fixture():
    # The result count is below the local lookup and vehicle controls. A
    # successful GET can leave both the header and the last card off screen.
    # Scroll the owned form only, without re-submitting the code or relying
    # on the offline text above it. The caller checks the return unassisted.
    reveal_catalog_result("Варианты: 14. Проверьте протокол и ЭБУ.")
    anchor="Учебная ссылка на A16 r1"
    reveal_catalog_result(anchor,attempts=36)
    tap(anchor)
    return anchor


def catalog_master(evidence, door_title):
    open_catalog_tree()
    for label in ("Грузовики","Scania","R420","Трансмиссия","GMS · управление КПП","Контроллеры","Коды ошибок"):
        tap(label)
    save(evidence,"catalog-tree-empty","ТехБаза · Материалы","В этом разделе пока нет подтверждённых материалов.")
    for title in ("Тип материала","Подтип","Блок","Система","Серия или модель","Марка","Тип техники"):
        back()
        wait_for("ТехБаза · "+title)
    for label in ("Грузовики","Mercedes-Benz","Actros MP4","Кабина и кузов","Двери, стеклоочистители и кабина","A16 · дверь водителя","Коды ошибок",door_title):
        tap(label)
    # The card heading is different from the legacy reader; wait for its own
    # native material and verify exact HTTP material + illustration downstream.
    save(evidence,"catalog-tree-a16","Карточка ТехБазы","Версия r1","Иллюстрация из ТехБазы")
    back()
    wait_for("ТехБаза · Материалы")
    for title in ("Тип материала","Подтип","Блок","Система","Серия или модель","Марка","Тип техники","Справочники"):
        back()
        wait_for("ТехБаза · "+title if title!="Справочники" else title)
    back()
    open_catalog_dtc()
    catalog_pair("5242860","170")
    save(evidence,"catalog-dtc-overflow",DTC_SCREEN,"SPN: от 0 до 524287, до 6 цифр.","FMI: от 0 до 31, до 2 цифр.",
         forbidden=("524286:17 · J1939 · TESTPAIR",))
    tree,_=hierarchy()
    submit=[n for n in tree.iter("node") if n.get("package")==PACKAGE and n.get("resource-id")=="traksos_mini_dtc_submit"]
    if len(submit)!=1 or submit[0].get("enabled")!="false":
        raise RuntimeError("The exact diagnostic search button must be disabled after overflow")
    tap("Точный код")
    tap("SPN/FMI")
    catalog_pair("524286","17")
    tap(CATALOG_SUBMIT)
    exact_pair="524286:17 · J1939 · TESTPAIR"
    forbidden_pair=("524286:17 · OEM · TESTOEM","Иллюстрация из ТехБазы")
    save(evidence,"catalog-dtc-exact-pair",DTC_SCREEN,exact_pair,
         forbidden=forbidden_pair,
         reveal_contract=lambda:reveal_catalog_result(exact_pair,forbidden=forbidden_pair))
    tap("SPN/FMI")
    # Selecting the existing format locates the chip at the top. First
    # prove both exact editor values there, then reveal the existing result.
    # The final request ledger still requires exactly one typed-pair request.
    save(evidence,"catalog-dtc-reselected-inputs",DTC_SCREEN,"524286","17",
         forbidden=forbidden_pair,reveal_contract=catalog_reselected_inputs)
    save(evidence,"catalog-dtc-reselected",DTC_SCREEN,"524286","17",exact_pair,
         forbidden=forbidden_pair,
         reveal_contract=lambda:reveal_catalog_result(exact_pair,forbidden=forbidden_pair))
    tap("Точный код")
    catalog_digits("traksos_mini_dtc_query","QA-SCROLL-R1")
    tap(CATALOG_SUBMIT)
    scroll_anchor=open_scroll_fixture()
    save(evidence,"catalog-dtc-scrolled-detail","Карточка ТехБазы","Версия r1","Иллюстрация из ТехБазы")
    back()
    # Do not scroll or repeat the request: the A16 link must already be in view.
    save(evidence,"catalog-dtc-scrolled-return",DTC_SCREEN,scroll_anchor,forbidden=(CATALOG_SUBMIT,))
    try:
        adb("shell","cmd","connectivity","airplane-mode","enable")
        wait_default_network("offline")
        stale=("524286:17 · J1939 · TESTPAIR",scroll_anchor,"Иллюстрация из ТехБазы")
        save(evidence,"catalog-dtc-offline",DTC_SCREEN,CATALOG_OFFLINE_COPY,forbidden=stale,
             reveal_contract=lambda:reveal_catalog_result(CATALOG_OFFLINE_COPY,forbidden=stale))
    finally:
        adb("shell","cmd","connectivity","airplane-mode","disable")
    wait_default_network("online")
    restore_fixture_reverse_after_radio(evidence,"catalog-online")
    back()
    wait_for("База ошибок")
    back()

def catalog_driver(evidence):
    open_catalog_tree()
    save(evidence,"catalog-tree-driver-denied","ТехБаза · Тип техники",DENIED,forbidden=("Грузовики",))
    back()
    wait_for("Справочники")
    back()

def default_network_state(dump):
    """Only parse Android ConnectivityService's authoritative default-network field."""
    matches=re.findall(r"^\s*Active default network:[ \t]*(none|[0-9]+)[ \t]*\r?$",dump,re.M)
    if len(matches)!=1:
        return None
    return "offline" if matches[0]=="none" else "online"

def wait_default_network(expected, attempts=12):
    consecutive=0
    for attempt in range(attempts):
        dump=adb("shell","dumpsys","connectivity",timeout=8).decode(errors="replace")
        consecutive=consecutive+1 if default_network_state(dump)==expected else 0
        if consecutive>=2:
            return
        if attempt+1<attempts:
            time.sleep(.8)
    raise RuntimeError(f"Android test network did not stabilize as {expected}")


# This reverse listener exists only in the disposable native HTTPS fixture.
# A radio transition can lose its ADB transport even when Android reports
# a default network. Do not repair the app, repeat an HTTP request, or accept
# a different local/remote binding as equivalent.
FIXTURE_REVERSE_PORT="tcp:18443"

def fixture_reverse_state(output):
    """Parse only the exact fixture mapping; malformed or duplicate is unsafe."""
    matches=[]
    for line in output.splitlines():
        fields=line.split()
        if not fields:
            continue
        if len(fields) not in (2,3):
            return "ambiguous"
        local,remote=fields[-2:]
        if local==FIXTURE_REVERSE_PORT:
            matches.append(remote)
    if not matches:
        return "missing"
    if matches==[FIXTURE_REVERSE_PORT]:
        return "exact"
    return "ambiguous"

def inspect_fixture_reverse():
    return fixture_reverse_state(adb("reverse","--list",timeout=8).decode(errors="replace"))

def require_fixture_reverse():
    if inspect_fixture_reverse()!="exact":
        raise RuntimeError("Native HTTPS fixture reverse listener absent or ambiguous")

def restore_fixture_reverse_after_radio(evidence,phase):
    """Only call after verified network restoration; repair missing test binding once."""
    before=inspect_fixture_reverse()
    after=before
    if before=="missing":
        adb("reverse","--no-rebind",FIXTURE_REVERSE_PORT,FIXTURE_REVERSE_PORT,timeout=8)
        after=inspect_fixture_reverse()
    # Persist only state, not emulator serials, keys or other mappings.
    with (evidence/"fixture-reverse-events.jsonl").open("a",encoding="utf-8") as fp:
        fp.write(json.dumps({"phase":phase,"before":before,"after":after})+"\n")
    if after!="exact":
        raise RuntimeError("Native HTTPS fixture reverse listener did not recover exactly")

ZOOM_OPEN="Увеличить схему"
ZOOM_TITLE="Увеличенная схема"
ZOOM_CLOSE="К карточке"

def open_diagram_zoom():
    reveal_reader(ZOOM_OPEN)
    tap(ZOOM_OPEN)
    wait_for(ZOOM_TITLE,ZOOM_CLOSE,"150 %")

def rendered_ford_zoom_colours(evidence,stem):
    # Compare only the actual rendered SVG viewport, not the percentage text
    # or the outline of the focusable scale buttons. Crop before scrollbars.
    for _ in range(8):
        tree,_=hierarchy()
        candidates=[bounds(n) for n in tree.iter("node") if n.get("package")==PACKAGE and
                    n.get("class")=="android.webkit.WebView" and bounds(n)]
        if candidates:
            left,top,right,bottom=candidates[0]
            box=(left+24,top+64,right-24,min(bottom-24,top+520))
            png=adb("exec-out","screencap","-p",timeout=10)
            counts=vector_pixels(png,box,(bytes.fromhex("f3f6f9"),bytes.fromhex("ffffff")))
            if sum(counts)>2000:
                (evidence/(stem+"-zoom-pixels.json")).write_text(json.dumps({"region":box,"counts":counts}))
                return counts
        time.sleep(.45)
    raise RuntimeError("The enlarged Ford illustration did not render inside its own viewport")

def prove_diagram_zoom(evidence,stem,*,system_back,verify_render=False):
    open_diagram_zoom()
    tap("Приблизить")
    save(evidence,stem+"-zoom-200",ZOOM_TITLE,ZOOM_CLOSE,"200 %")
    enlarged=rendered_ford_zoom_colours(evidence,stem+"-200") if verify_render else None
    tap("Отдалить")
    tap("Отдалить")
    wait_for("100 %")
    if enlarged is not None:
        normal=rendered_ford_zoom_colours(evidence,stem+"-100")
        if sum(abs(x-y) for x,y in zip(enlarged,normal))<=1000:
            raise RuntimeError("Ford 200% must change the rendered circuit, not just the numerical caption")
    if system_back:
        back()
    else:
        tap(ZOOM_CLOSE)
    # The same launcher must still be visible: reopening the material or
    # returning to the form is not acceptable as a test fallback.
    save(evidence,stem+"-zoom-return",READER,ZOOM_OPEN,forbidden=(ZOOM_TITLE,ZOOM_CLOSE))

FORD_MODEL_HINT="Укажите точную модель из ТехБазы: F-MAX или F-LINE. Не подменяйте ими F-MAX MCA или F-LINE 9L."

def prove_fline_f19(evidence):
    field("F-LINE","Модель из ТехБазы",evidence)
    reveal_reader(FORD_MODEL_HINT)
    save(evidence,"master-ford-fline-model-hint",FORD_MODEL_HINT)
    tap_orientation("traksos_mini_orientation_list","Найти схемы по модели")
    reveal_reader("Выберите систему")
    save(evidence,"master-ford-fline-two-boards","Выберите систему",FORD_FLINE_F19_CASES[0][0],FORD_FLINE_F19_CASES[1][0])
    for index,(board,identity,label,amps) in enumerate(FORD_FLINE_F19_CASES):
        reveal_reader(board)
        tap(board)
        tap_orientation("traksos_mini_orientation_"+identity,label)
        stem="master-"+identity
        save_loaded(evidence,stem,FORD_FLINE_F19_VECTOR,version_from_below=index>0)
        reveal_reader("Подтверждённые характеристики")
        save(evidence,stem+"-rating","Подтверждённые характеристики",amps)
        # The rating scrolls past the return buttons, which are above the card.
        reveal_reader("К списку схем",top_first=True)
        tap("К списку схем")
        reveal_reader("К списку систем",top_first=True)
        tap("К списку систем")
        reveal_reader("Выберите систему",top_first=True)
    field("F-LINE 9L","Модель из ТехБазы",evidence)
    tap_orientation("traksos_mini_orientation_list","Найти схемы по модели")
    reveal_reader(ORIENTATIONS_EMPTY)
    save(evidence,"master-ford-fline-other-model",ORIENTATIONS_EMPTY,forbidden=(FIGURE,))


MAZ_BATTERY_ID="maz-5440-s-battery-pair"
MAZ_BATTERY_TITLE="МАЗ-5440С5/С9 · Стартерные батареи в контейнере"
MAZ_BATTERY_VECTOR=(bytes.fromhex("122336"),bytes.fromhex("273d51"))

def prove_maz_5440s(evidence):
    # Reopen the ordinary reference catalog. No shell text, intent extras or
    # alternate Latin spellings for MAZ: the actual UI chooses both executions.
    adb("shell","am","force-stop",PACKAGE)
    started=adb("shell","am","start","-W","-n",COMPONENT,timeout=45).decode(errors="replace")
    if "Status: ok" not in started:
        raise RuntimeError("Could not reopen the linked Mini reference catalog")
    home,_=wait_for("Справочники")
    if not any(n.get("package")==PACKAGE and n.get("text")=="Справочники" and point(n) for n in home.iter("node")):
        raise RuntimeError("Mini did not expose its own reference catalog")
    reader("МАЗ","5440")
    guarded_vehicle_pair("МАЗ","5440")
    tap_orientation("traksos_mini_orientation_list","Найти схемы по модели")
    reveal_reader(ORIENTATIONS_EMPTY)
    save(evidence,"master-maz-generic-family-empty",ORIENTATIONS_EMPTY,
         forbidden=(FIGURE,MAZ_BATTERY_TITLE))
    for model,stem in (("5440С5","master-maz-c5-battery"),("5440С9","master-maz-c9-battery")):
        reveal_reader("Выбрать "+model,top_first=True)
        tap("Выбрать "+model)
        guarded_vehicle_pair("МАЗ",model)
        tap_orientation("traksos_mini_orientation_list","Найти схемы по модели")
        # The current 22-item catalog is flat; the UI adds a system chooser
        # only above 24 items. Still require the correct section and card.
        reveal_reader("АКБ и выключатель питания")
        tap_orientation("traksos_mini_orientation_"+MAZ_BATTERY_ID,MAZ_BATTERY_TITLE)
        save_loaded(evidence,stem,MAZ_BATTERY_VECTOR)
        tap("К списку схем")


def prove_offline(evidence):
    # The outer guard permits only one disposable emulator. Verify actual loss
    # independently of the radio command and do not persist a connectivity dump.
    wait_default_network("online")
    lost=False
    try:
        adb("shell","cmd","connectivity","airplane-mode","enable")
        wait_default_network("offline")
        lost=True
        (evidence/"offline-network-probe.json").write_text(json.dumps({"defaultNetworkLost":True}))
        # Removing the material can leave the viewport below the status or
        # snap it back to the form. The status follows the exact-code editor.
        reveal_reader(OFFLINE,top_first=True)
        save(evidence,"master-offline",OFFLINE,
             forbidden=(FIGURE,"Версия r1","Подтверждённые характеристики",ZOOM_OPEN,ZOOM_TITLE,ZOOM_CLOSE))
        pos=locate("Загрузить из ТехБазы",reader_only=True,top_first=True)
        tree,_=hierarchy()
        if not any(n.get("package")==PACKAGE and point(n)==pos and n.get("enabled")=="false"
                   for n in tree.iter("node")):
            raise RuntimeError("Server material action must be disabled offline")
    except Exception:
        if lost:
            # Outer main failure evidence is taken after finally restores the radio.
            # Capture this separately at the failing stage while evidence is relevant.
            save_failure(evidence.parent,evidence,stem="reader-offline-failure")
        raise
    finally:
        adb("shell","cmd","connectivity","airplane-mode","disable")
    # The separate driver scenario must not be satisfied by a broken network.
    wait_default_network("online")
    restore_fixture_reverse_after_radio(evidence,"reader-online")

def main():
    devices=[s.split() for s in adb("devices").decode().splitlines()[1:] if s.strip()]
    if len(devices)!=1 or len(devices[0])<2 or devices[0][1]!="device" or not devices[0][0].startswith("emulator-"):
        raise RuntimeError("A fresh dedicated emulator is required")
    root=Path(os.environ["QA_MINI_NATIVE_DIR"])
    (root/"evidence").mkdir(exist_ok=True)
    evidence=root/"evidence"
    keys=json.loads((root/"keys.json").read_text())
    scene=json.loads((root/"scene.json").read_text())
    try:
        adb("shell","wm","size","1080x2340")
        adb("shell","wm","density","480")
        adb("shell","settings","put","system","font_scale","1.0")
        account(keys["master"],evidence)
        catalog_master(evidence,scene["doorTitle"])
        reader()
        field("Actros MP4","Модель из ТехБазы",evidence)
        field("A16","ЭБУ, например A16",evidence)
        field("40F0E3","Точный код",evidence)
        require_fixture_reverse()
        tap_live_fault_action()
        save_loaded(evidence,"master-fault-exact",DOOR_VECTOR)
        field("A99","ЭБУ, например A16",evidence)
        tap_live_fault_action()
        wait_for("Для выбранного запроса подробная карточка недоступна")
        save(evidence,"master-fault-wrong-ecu","Для выбранного запроса подробная карточка недоступна",forbidden=("Иллюстрация из ТехБазы",))
        tap("Сверены Actros 963 (MP4) и коробка 715",check=True)
        for token,label in (("A5","A5 · управление КПП"),("Y900","Y900 · исполнительный узел"),("B505","B505 · температура масла")):
            tap(label)
            save_loaded(evidence,"master-"+token)
            if token=="B505":
                reveal_reader("Подтверждённые характеристики")
                save(evidence,"master-B505-parameters","Подтверждённые характеристики","3 конт.")
        # A visible protected zoom window must be removed on real loss of
        # default connectivity, not remain as a stale overlay over the reader.
        open_diagram_zoom()
        prove_offline(evidence)
        field("Iveco","Марка из ТехБазы",evidence)
        field("Eurocargo Euro VI","Модель из ТехБазы",evidence)
        tap_orientation("traksos_mini_orientation_list","Найти схемы по модели")
        chosen="Eurocargo Euro VI · 61071 · основной разъём надстройщика"
        tap_orientation("traksos_mini_orientation_iveco-eurocargo-euro6-61071",chosen)
        save_loaded(evidence,"master-iveco-61071-no-code",IVECO_VECTOR)
        tap("К списку схем")
        reveal_reader(chosen,top_first=True)
        field("Eurocargo 2008","Модель из ТехБазы",evidence)
        tap_orientation("traksos_mini_orientation_list","Найти схемы по модели")
        no_schema=ORIENTATIONS_EMPTY
        reveal_reader(no_schema)
        save(evidence,"master-iveco-other-model",no_schema,forbidden=(FIGURE,chosen))

        field("Volvo","Марка из ТехБазы",evidence)
        field("Volvo FH4",MODEL_EDITOR,evidence,from_make="Volvo")
        guarded_vehicle_pair("Volvo","Volvo FH4")
        tap_orientation("traksos_mini_orientation_list","Найти схемы по модели")
        category="Опрокидывание кабины · 5"
        volvo_fuse="Volvo FH4 · F45 · Предохранитель насоса кабины"
        reveal_reader("Выберите систему")
        save(evidence,"master-volvo-fh4-system-index","Выберите систему",forbidden=(volvo_fuse,))
        tap(category)
        tap(volvo_fuse)
        save_loaded(evidence,"master-volvo-fh4-ka-f45",VOLVO_KA_VECTOR)
        prove_diagram_zoom(evidence,"master-volvo-fh4-ka-f45",system_back=True)
        reveal_reader("Подтверждённые характеристики")
        save(evidence,"master-volvo-fh4-ka-f45-rating","Подтверждённые характеристики","30 А")
        tap("К списку схем")
        tap("К списку систем")
        reveal_reader("Выберите систему",top_first=True)
        save(evidence,"master-volvo-fh4-return-to-systems","Выберите систему",forbidden=(volvo_fuse,))
        field("FH3",MODEL_EDITOR,evidence)
        guarded_vehicle_pair("Volvo","FH3")
        tap_orientation("traksos_mini_orientation_list","Найти схемы по модели")
        reveal_reader(ORIENTATIONS_EMPTY)
        save(evidence,"master-volvo-fh3-empty",ORIENTATIONS_EMPTY,forbidden=(FIGURE,volvo_fuse,category))

        # Ford uses a different, single-system list. Do not let a successful
        # Volvo screenshot stand in for the Ford server SVG or exact model.
        field("Ford Trucks","Марка из ТехБазы",evidence)
        field("F-MAX","Модель из ТехБазы",evidence)
        tap_orientation("traksos_mini_orientation_list","Найти схемы по модели")
        ford_label="F-MAX · Кабина · Габариты надстройки"
        tap_orientation("traksos_mini_orientation_ford-fmax-electrical-cab-park",ford_label)
        save_loaded(evidence,"master-ford-fmax-cab-park",FORD_FMAX_CAB_VECTOR)
        prove_diagram_zoom(evidence,"master-ford-fmax-cab-park",system_back=False,verify_render=True)
        tap("К списку схем")
        field("F-MAX MCA","Модель из ТехБазы",evidence)
        tap_orientation("traksos_mini_orientation_list","Найти схемы по модели")
        reveal_reader(ORIENTATIONS_EMPTY)
        save(evidence,"master-ford-fmax-mca-empty",ORIENTATIONS_EMPTY,forbidden=(FIGURE,ford_label))
        prove_fline_f19(evidence)
        prove_maz_5440s(evidence)

        adb("shell","pm","clear",PACKAGE)
        account(keys["driver"],evidence)
        catalog_driver(evidence)
        reader()
        tap("Сверены Actros 963 (MP4) и коробка 715",check=True)
        tap("A5 · управление КПП")
        wait_for("Проверьте доступ мастера и действующую подписку")
        save(evidence,"driver-refused","Проверьте доступ мастера и действующую подписку",forbidden=("Иллюстрация из ТехБазы",))
        field("Iveco","Марка из ТехБазы",evidence)
        field("Eurocargo Euro VI","Модель из ТехБазы",evidence)
        tap_orientation("traksos_mini_orientation_list","Найти схемы по модели")
        denied=ORIENTATIONS_DENIED
        reveal_reader(denied)
        save(evidence,"driver-orientation-refused",denied,forbidden=(FIGURE,chosen,"Узлы PowerShift 3 без кода",ZOOM_OPEN,ZOOM_TITLE))
        requests=json.loads((root/"requests.json").read_text())
        for ident in ("volvo-fh4-aux-ka-f45","ford-fmax-electrical-cab-park"):
            for suffix in ("/r1","/r1/illustration"):
                path="/api/mini/techbase/materials/"+ident+suffix
                hits=[x for x in requests if x["role"]=="master" and x["route"]==path]
                assert len(hits)==1 and hits[0]["status"]==200, "Zoom must not repeat a protected material read"
        def has(role,status,suffix):
            return any(x["role"]==role and x["status"]==status and x["route"].endswith(suffix) for x in requests)
        for id in ("a5-tcm","y900-positioner","b505-oil-temperature"):
            assert has("master",200,id+"/r1") and has("master",200,id+"/r1/illustration")
        assert has("master",200,"/fault") and has("master",404,"/fault") and has("driver",403,"a5-tcm/r1")
        assert has("master",200,"actros-door-dtc-a16-40f0e3/r1/illustration")
        assert has("master",200,"/orientations") and has("driver",403,"/orientations")
        assert has("master",200,"iveco-eurocargo-euro6-61071/r1/illustration")
        assert has("master",200,"volvo-fh4-aux-ka-f45/r1")
        assert has("master",200,"volvo-fh4-aux-ka-f45/r1/illustration")
        for suffix in ("/r1","/r1/illustration"):
            path="/api/mini/techbase/materials/"+MAZ_BATTERY_ID+suffix
            hits=[x for x in requests if x["role"]=="master" and x["route"]==path]
            assert len(hits)==2 and all(x["status"]==200 for x in hits), "Both exact MAZ executions must fetch r1 over HTTPS"
        for _,identity,_,_ in FORD_FLINE_F19_CASES:
            assert has("master",200,identity+"/r1") and has("master",200,identity+"/r1/illustration")
        assert has("master",200,"/subscription") and has("driver",200,"/subscription")
        assert has("master",200,"/structure") and has("driver",403,"/structure")
        assert sum(x["route"]=="/api/mini/techbase/dtc" and x["role"]=="master" and
                   x["status"]==200 and x.get("exactSyntheticPair") is True for x in requests)==1
        assert sum(x["route"]=="/api/mini/techbase/dtc" and x["role"]=="master" and
                   x["status"]==200 and x.get("contextScroll") is True for x in requests)==1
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
