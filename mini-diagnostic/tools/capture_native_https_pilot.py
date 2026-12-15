"""Exact Mini server-card UI on a disposable Android emulator, never a phone."""
import json
import os
import re
import time
from pathlib import Path
from capture_android_ui import adb, back, hierarchy, launch, point, save, wait_for

PACKAGE = "ru.traksos.minidiagnostic"

def locate(value, check=False):
    for direction in (0, 1, -1):
        for _ in range(1 if not direction else 8):
            root, _ = hierarchy()
            for node in root.iter("node"):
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
                y1, y2 = (1740, 780) if direction == 1 else (780, 1740)
                adb("shell", "input", "swipe", "540", str(y1), "540", str(y2), "430")
                time.sleep(.25)
    raise RuntimeError(f"Exact pilot control not visible: {value}")

def tap(value, check=False):
    adb("shell", "input", "tap", *map(str, locate(value,check)))

def field(text, label):
    tap(label)
    adb("shell", "input", "keycombination", "113", "29")
    adb("shell", "input", "text", text.replace(" ", "%s"))
    back()

def account(key):
    launch()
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
    wait_for("Код в общей ТехБазе")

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
        account(keys["master"])
        reader()
        tap("Сверены Actros 963 (MP4) и коробка 715",check=True)
        for token,label in (("A5","A5 · управление КПП"),("Y900","Y900 · исполнительный узел"),("B505","B505 · температура масла")):
            tap(label)
            locate("Версия r1")
            save(evidence,"master-"+token,"Версия r1","Иллюстрация из ТехБазы")
            if token=="B505":
                locate("Подтверждённые характеристики")
                save(evidence,"master-B505-parameters","Подтверждённые характеристики","3 конт.")
        field("Actros  MP4","Модель из ТехБазы")
        field("A16","ЭБУ, например A16")
        field("40F0E3","Точный код")
        tap("Загрузить из ТехБазы")
        locate("Версия r1")
        save(evidence,"master-fault-exact","Версия r1","Иллюстрация из ТехБазы")
        field("A99","ЭБУ, например A16")
        tap("Загрузить из ТехБазы")
        wait_for("Для выбранного запроса подробная карточка недоступна")
        save(evidence,"master-fault-wrong-ecu","Для выбранного запроса подробная карточка недоступна",forbidden=("Иллюстрация из ТехБазы",))
        adb("shell","pm","clear",PACKAGE)
        account(keys["driver"])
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
    finally:
        adb("reverse","--remove","tcp:18443")
        adb("shell","pm","clear",PACKAGE)

if __name__=="__main__":
    main()
