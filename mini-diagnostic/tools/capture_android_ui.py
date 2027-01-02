"""Capture the real isolated debug APK on Android; no vehicle I/O.

Run after installing the debug APK on a dedicated emulator. Never on a user's
phone: display size, density and font scale are changed for the test.
"""
import argparse
import json
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from pathlib import Path

PACKAGE = "ru.traksos.minidiagnostic"
DUMP = "/sdcard/mini-ui-review.xml"

def adb(*args, timeout=30):
    return subprocess.check_output(["adb", *args], timeout=timeout)

def hierarchy():
    # UiAutomator can return a null root while Android is transitioning,
    # leaving the previous dump on disk even when the command exits zero.
    # Only a fresh, nonempty hierarchy may drive a tap or scroll.
    for attempt in range(3):
        try:
            adb("shell", "rm", "-f", DUMP)
            result = adb("shell", "uiautomator", "dump", DUMP, timeout=20)
            if b"null root node" in result.lower():
                raise ET.ParseError("UiAutomator returned a null root")
            raw = adb("shell", "cat", DUMP)
            root = ET.fromstring(raw)
            if root.tag != "hierarchy" or root.find("node") is None:
                raise ET.ParseError("Empty UI hierarchy")
            return root, raw
        except (subprocess.SubprocessError, ET.ParseError):
            if attempt == 2:
                raise
            time.sleep(0.35)

def labels(root):
    return " ".join(
        " ".join((node.get("text", ""), node.get("content-desc", "")))
        for node in root.iter("node")
    )

def wait_for(*expected, timeout=35):
    deadline = time.monotonic() + timeout
    last = ""
    while time.monotonic() < deadline:
        try:
            root, raw = hierarchy()
            last = labels(root)
            if all(word in last for word in expected):
                return root, raw
        except (subprocess.SubprocessError, ET.ParseError):
            pass
        time.sleep(0.7)
    raise RuntimeError(f"Missing screen labels {expected!r}; observed {last[:1500]!r}")

def bounds(node):
    match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
    if not match:
        return None
    x1, y1, x2, y2 = map(int, match.groups())
    return (x1, y1, x2, y2) if x2 > x1 and y2 > y1 else None


def point(node):
    box = bounds(node)
    if not box:
        return None
    x1, y1, x2, y2 = box
    return ((x1+x2)//2, (y1+y2)//2)


def largest_app_scroll_viewport(root):
    scrolls = [(node, bounds(node)) for node in root.iter("node")
               if node.get("scrollable") == "true" and node.get("package") == PACKAGE]
    scrolls = [(node, box) for node, box in scrolls if box]
    return max(scrolls, key=lambda entry: (entry[1][2]-entry[1][0])*(entry[1][3]-entry[1][1]), default=None)


def narrow_tile_action(root, label):
    # UIAutomator clips text bounds at the ScrollView boundary. A clipped
    # semantic label is not a readable tile, even if it is in the XML.
    selected = largest_app_scroll_viewport(root)
    if not selected:
        return None
    viewport, (left, top, right, bottom) = selected
    span = bottom-top
    inset = max(4, span//30)
    step = span*45//100
    reverse = False
    for node in viewport.iter("node"):
        if label not in (node.get("text"), node.get("content-desc")):
            continue
        box = bounds(node)
        if not box:
            continue
        if box[1] >= top+inset and box[3] <= bottom-inset:
            return ("ready",)
        # A partial hit calls for a small correction. If clipped at the top
        # of the viewport, move back rather than skipping the tile again.
        step = span//5
        reverse = box[1] < top+inset
    x = (left+right)//2
    center = (top+bottom)//2
    start, end = center+step//2, center-step//2
    return ("swipe", x, end if reverse else start, start if reverse else end)


def exact_clickable_enabled(root,label):
    owners={child:parent for parent in root.iter("node") for child in parent}
    states=[]
    for node in root.iter("node"):
        if node.get("package")!=PACKAGE or label not in (node.get("text"),node.get("content-desc")) or not point(node):
            continue
        while node is not None and node.get("package")==PACKAGE:
            if node.get("clickable")=="true":
                states.append(node.get("enabled")=="true")
                break
            node=owners.get(node)
    return states[0] if len(states)==1 else None

def reveal_narrow_tile(label):
    for attempt in range(10):
        root, _ = hierarchy()
        action = narrow_tile_action(root, label)
        if action and action[0] == "ready":
            return
        if action and attempt < 9:
            _, x, start, end = action
            adb("shell", "input", "swipe", str(x), str(start), str(x), str(end), "650")
        time.sleep(.5)
    raise RuntimeError(f"Unable to reveal a completely visible narrow tile {label!r}")


def exact_action_point(root, label):
    """Only a unique, enabled app-owned clickable control can satisfy an action."""
    owners = {child: parent for parent in root.iter("node") for child in parent}
    targets = {}
    for node in root.iter("node"):
        if (node.get("package") != PACKAGE or
                label not in (node.get("text"), node.get("content-desc")) or not point(node)):
            continue
        target = node
        while target is not None and target.get("package") == PACKAGE:
            if target.get("clickable") == "true":
                if target.get("enabled") == "true" and point(target):
                    targets[target] = point(node)
                break
            target = owners.get(target)
    return next(iter(targets.values())) if len(targets) == 1 else None


def reveal(label, *, exact=False):
    # A missing or stale app viewport must never result in a blind swipe.
    for attempt in range(13):
        root, raw = hierarchy()
        if exact:
            if exact_action_point(root, label) is not None:
                return root, raw
        elif any(point(n) and n.get("package") == PACKAGE and
                 (label in n.get("text", "") or label in n.get("content-desc", ""))
                 for n in root.iter("node")):
            return root, raw
        if attempt == 12:
            break
        selected = largest_app_scroll_viewport(root)
        if selected is None:
            raise RuntimeError(f"No app scroll viewport for {label!r}")
        _, (left, top, right, bottom) = selected
        x = (left+right)//2
        span = bottom-top
        if span < 24 or right-left < 24:
            raise RuntimeError(f"App scroll viewport too small for {label!r}")
        adb("shell", "input", "swipe", str(x), str(top+7*span//8), str(top+span//8), "400")
        time.sleep(.5)
    raise RuntimeError(f"Unable to reveal scroll target {label!r}")


def catalog_year_action(root, label):
    """Navigate only the app-owned descending year list, including recovery
    after the fast Android 35 LazyColumn scroll has passed the target."""
    if not re.fullmatch(r"[0-9]{4}", label):
        return None
    if not any(n.get("package")==PACKAGE and
               n.get("text","").startswith("Год выпуска ·") and point(n)
               for n in root.iter("node")):
        return None
    selected=largest_app_scroll_viewport(root)
    if selected is None:
        return None
    viewport,(left,top,right,bottom)=selected
    years=[int(n.get("text")) for n in viewport.iter("node")
           if n.get("package")==PACKAGE and point(n)
           and re.fullmatch(r"[0-9]{4}",n.get("text",""))]
    if not years or years!=sorted(set(years),reverse=True):
        return None
    target=int(label)
    pos=exact_action_point(root,label)
    if pos and target in years and left<pos[0]<right and top<pos[1]<bottom:
        return ("ready",*pos)
    # A visible disabled, duplicate, or ambiguous year must never be tapped.
    if min(years)<=target<=max(years):
        return None
    span=bottom-top
    if span<24 or right-left<24:
        return None
    x,center=(left+right)//2,(top+bottom)//2
    step=max(4,span*22//100)
    start,end=center+step//2,center-step//2
    # Descending years: older entries lie below, newer entries above.
    if target>max(years):
        start,end=end,start
    return ("swipe",x,start,end)

def tap_catalog_year(label):
    for attempt in range(33):
        root,_=hierarchy()
        action=catalog_year_action(root,label)
        if not action:
            raise RuntimeError(f"Catalog year not safely actionable: {label!r}")
        if action[0]=="ready":
            adb("shell","input","tap",str(action[1]),str(action[2]))
            return
        if attempt<32:
            _,x,start,end=action
            adb("shell","input","swipe",str(x),str(start),str(x),str(end),"650")
            time.sleep(.5)
    raise RuntimeError(f"Unable to reveal catalog year {label!r}")



def guided_year_action(root,label,available):
    """Available years first, each partition retains descending year order."""
    if not re.fullmatch(r"[0-9]{4}",label) or any(n.get("package")!=PACKAGE for n in root.findall("node")):
        return None
    if not any(n.get("package")==PACKAGE and n.get("text","").startswith("Год выпуска ·") and point(n) for n in root.iter("node")):
        return None
    selected=largest_app_scroll_viewport(root)
    if selected is None:return None
    viewport,box=selected
    rows=[(int(n.get("text")),exact_clickable_enabled(root,n.get("text")),n) for n in viewport.iter("node")
          if n.get("package")==PACKAGE and point(n) and re.fullmatch(r"[0-9]{4}",n.get("text",""))]
    if not rows or len({y for y,_,_ in rows})!=len(rows) or any(e is None for _,e,_ in rows):return None
    if [e for _,e,_ in rows]!=sorted((e for _,e,_ in rows),reverse=True):return None
    for status in (True,False):
        years=[y for y,e,_ in rows if e==status]
        if years!=sorted(years,reverse=True):return None
    target=int(label)
    present=[(e,n) for y,e,n in rows if y==target]
    if present:
        enabled,node=present[0]
        if enabled is not available:return None
        _,top,_,bottom=box
        _,y1,_,y2=bounds(node)
        inset=max(4,(bottom-top)//30)
        if y1<top+inset or y2>bottom-inset:return s6_step(box,reverse=y1<top+inset)
        if not available:return ("disabled",)
        pos=exact_action_point(root,label)
        return ("ready",*pos) if pos else None
    years=[y for y,e,_ in rows if e==available]
    if not years:return s6_step(box,reverse=available)
    if min(years)<=target<=max(years):return None
    return s6_step(box,reverse=target>max(years))


def reveal_guided_year(label,available,*,click=False):
    for attempt in range(33):
        root,raw=hierarchy()
        action=guided_year_action(root,label,available)
        if action is None:raise RuntimeError(f"Guided year not safely identified: {label}")
        if action[0] in ("ready","disabled"):
            if click:
                if action[0]!="ready":raise RuntimeError("Disabled year must never be tapped")
                adb("shell","input","tap",str(action[1]),str(action[2]))
            return root,raw
        if attempt<32:
            _,x,start,end=action
            adb("shell","input","swipe",str(x),str(start),str(x),str(end),"650")
            time.sleep(.5)
    raise RuntimeError(f"Unable to reveal guided year {label}")


QUICK_TRUCK_SEARCH = "Найти грузовик по модели"


def quick_truck_search_action(root):
    """Choose one small viewport-relative step on the normal vehicle screen.

    The SAE entry increased this scroll layout. A long fling can jump over
    the existing quick-search button; the lower vehicle tiles prove that we
    have passed it. Never swipe another app, a dialog or a different catalog.
    """
    selected = largest_app_scroll_viewport(root)
    if selected is None:
        return None
    viewport, (left, top, right, bottom) = selected
    app_labels = {value for node in viewport.iter("node")
                  if node.get("package") == PACKAGE and point(node)
                  for value in (node.get("text"), node.get("content-desc")) if value}
    position = exact_action_point(root, QUICK_TRUCK_SEARCH)
    if (QUICK_TRUCK_SEARCH in app_labels and position is not None and
            left < position[0] < right and top < position[1] < bottom):
        return ("ready", *position)
    if QUICK_TRUCK_SEARCH in app_labels:
        # A visible but disabled/ambiguous control is a failure, not a tap.
        return None
    lower = {"Тягач / грузовик", "1. Марка грузовика", "2. Модель / семейство", "2. Серия / модель",
             "3. Год выпуска", "Читать машину"}
    upper = {"Выберите технику", "Способ диагностики",
             "Поиск ответивших блоков на явно подтверждённых линиях, без выбора машины."}
    if not app_labels.intersection(lower | upper):
        return None
    span = bottom-top
    if span < 24 or right-left < 24:
        return None
    # Slow, overlapping 22% steps avoid Compose fling skipping a small tile.
    x, center = (left+right)//2, (top+bottom)//2
    step = max(4, span*22//100)
    start, end = center+step//2, center-step//2
    if app_labels.intersection(lower):
        start, end = end, start
    return ("swipe", x, start, end)


def reveal_quick_truck_search(*, click=False):
    for attempt in range(13):
        root, raw = hierarchy()
        action = quick_truck_search_action(root)
        if not action:
            raise RuntimeError("Vehicle quick-search not safely actionable")
        if action[0] == "ready":
            if click:
                adb("shell", "input", "tap", str(action[1]), str(action[2]))
            return root, raw
        if attempt < 12:
            _, x, start, end = action
            adb("shell", "input", "swipe", str(x), str(start), str(x), str(end), "650")
            time.sleep(.5)
    raise RuntimeError("Unable to reveal vehicle quick-search action")



S6_INDEX = "Отдельные блоки · 27"
S6_ENGINE = "Двигатель EMS S6 · 00"
# Same display order as ScaniaS6.addresses()/candidateTitle(), not a route table.
# This is a visual-only contract, used only after selecting Scania G 2011.
S6_BLOCK_LABELS = (
    S6_ENGINE, "Тормоза EBS · 0B", "Приборы · 17", "Задняя подвеска · 2F",
    "Обработка воздуха APS · 30", "Видимость · 1E", "Координатор COO · 27",
) + tuple("По каталогу · "+name+" · "+address for name,address in (
    ("Коробка GMS OPC4 / OPC5","03"), ("Замедлитель GMS RET","10"),
    ("Климат ACC","19"), ("LAS / LAS2","1D"), ("BCS","21"), ("AHS CTS","28"),
    ("DIS2","2A"), ("AUSM1","2C"), ("BWS","2E"), ("AHS ATA","44"),
    ("AHS WTA","45"), ("CSS","64"), ("Полный привод AWD","04"),
    ("OCS Euro 6","01"), ("Коробка GMS TMS","DC"), ("BWE BCI","E6"),
    ("FLC","E8"), ("MGU","F0"), ("BMU5","F3"), ("RTI","FB"),
))


def s6_block_view(root):
    """Fail closed on a different screen, active adapter or foreign overlay."""
    if any(n.get("package") != PACKAGE for n in root.findall("node")):
        return None
    own = [n for n in root.iter("node") if n.get("package") == PACKAGE and point(n)]
    texts = {n.get("text", "") for n in own}
    if not {"Нужно разрешение", "Autocom / Delphi · нет связи", "Связь не подтверждена"} <= texts:
        return None
    summaries = [n.get("text", "") for n in own
                 if re.fullmatch(r"[^·]+ · [^·]+ · [0-9]{4}", n.get("text", ""))]
    if summaries and summaries != ["Scania · G · 2011"]:
        return None
    selected = largest_app_scroll_viewport(root)
    if not selected:
        return None
    viewport, box = selected
    left, top, right, bottom = box
    if bottom-top < 24 or right-left < 24:
        return None
    if any(n.get("package") != PACKAGE and point(n) for n in viewport.iter("node")):
        return None
    nodes = [n for n in viewport.iter("node") if n.get("package") == PACKAGE and point(n)]
    return viewport, box, nodes


def s6_step(box, reverse=False):
    left, top, right, bottom = box
    span = bottom-top
    center = (top+bottom)//2
    step = max(4, span*22//100)
    start, end = center+step//2, center-step//2
    return ("swipe", (left+right)//2, end if reverse else start, start if reverse else end)


def s6_disclosure_state(root, nodes):
    matches = [n for n in nodes if n.get("text") == S6_INDEX]
    if len(matches) != 1 or exact_clickable_enabled(root,S6_INDEX) is not True:
        return None
    label = matches[0]
    owners = {child:parent for parent in root.iter("node") for child in parent}
    card = owners.get(label)
    while card is not None and card.get("package") == PACKAGE and card.get("clickable") != "true":
        card = owners.get(card)
    if card is None or card.get("package") != PACKAGE:
        return None
    symbols = [n.get("text") for n in card.iter("node") if n.get("package") == PACKAGE
               and n.get("text") in ("+", "−") and point(n)]
    if len(symbols) != 1:
        return None
    return label, symbols[0]


def s6_index_action(root):
    """Fully reveal the collapsed disclosure before opening it."""
    view = s6_block_view(root)
    if view is None:
        return None
    _, box, nodes = view
    state = s6_disclosure_state(root,nodes)
    if state is None or state[1] != "+":
        return None
    label = state[0]
    if any(n.get("text") in S6_BLOCK_LABELS for n in nodes):
        return None
    _, top, _, bottom = box
    _, y1, _, y2 = bounds(label)
    inset = max(4,(bottom-top)//30)
    if y1 < top+inset or y2 > bottom-inset:
        return s6_step(box, reverse=y1 < top+inset)
    pos = exact_action_point(root,S6_INDEX)
    return ("tap",*pos) if pos else None


def s6_engine_action(root):
    """Find the real disabled first block using the ordered offline list.
    Long generic swipes can overshoot it and reach the last seven cards.
    """
    view = s6_block_view(root)
    if view is None:
        return None
    _, box, nodes = view
    if any(n.get("text","").startswith("По каталогу · ") and n.get("text") not in S6_BLOCK_LABELS for n in nodes):
        return None
    cards = [n for n in nodes if n.get("text") in S6_BLOCK_LABELS]
    # Recognized titles must be unique, in original vertical display order,
    # and actually disabled. Child text can be enabled although its card is not.
    indices = [S6_BLOCK_LABELS.index(n.get("text")) for n in cards]
    if indices != sorted(set(indices)) or any(
        exact_clickable_enabled(root,n.get("text")) is not False for n in cards
    ):
        return None
    ys = [bounds(n)[1] for n in cards]
    if ys != sorted(set(ys)):
        return None
    state = s6_disclosure_state(root,nodes)
    if state is not None and state[1] != "−":
        return None
    if cards and indices[0] == 0:
        _, top, _, bottom = box
        _, y1, _, y2 = bounds(cards[0])
        inset = max(4,(bottom-top)//30)
        if y1 < top+inset or y2 > bottom-inset:
            return s6_step(box, reverse=y1 < top+inset)
        return ("ready",)
    if cards:
        # At least one exact later disabled S6 card proves the first is above.
        return s6_step(box, reverse=True)
    if state is not None and state[1] == "−":
        return s6_step(box)
    return None


def open_s6_block_index():
    for attempt in range(5):
        root,_ = hierarchy()
        action = s6_index_action(root)
        if action is None:
            raise RuntimeError("Scania block index not safely actionable")
        if action[0] == "tap":
            adb("shell","input","tap",str(action[1]),str(action[2]))
            return
        if attempt < 4:
            _,x,start,end = action
            adb("shell","input","swipe",str(x),str(start),str(x),str(end),"650")
            time.sleep(.5)
    raise RuntimeError("Unable to fully reveal Scania block index")


def reveal_s6_engine():
    for attempt in range(33):
        root,raw = hierarchy()
        action = s6_engine_action(root)
        if action and action[0] == "ready":
            return root,raw
        if action is None:
            # One tap can briefly precede Compose recomposition. Wait without
            # any gesture; later mismatches fail closed, not blind-scroll.
            if attempt < 3:
                time.sleep(.5)
                continue
            raise RuntimeError("Expanded offline Scania block list not safely identifiable")
        if attempt < 32:
            _,x,start,end = action
            adb("shell","input","swipe",str(x),str(start),str(x),str(end),"650")
            time.sleep(.5)
    raise RuntimeError("Unable to reveal disabled first Scania block")


def capture_identity_read_entries(output):
    """Show the real SAE metadata actions without an adapter or vehicle I/O."""
    launch()
    wait_for("Подключение", "База ошибок", "Справочники", "Диагностика")
    tap("Диагностика", exact=True)
    tap("Ручной поиск",exact=True)
    wait_for("Фирменная диагностика", "Универсальная SAE J1939")
    tap("Универсальная SAE J1939", exact=True)
    wait_for("По марке и модели", "Без марки и модели")
    tap("По марке и модели", exact=True)
    wait_for("Выберите марку", "Поиск марки")
    reveal("Scania", exact=True)
    tap("Scania", exact=True)
    wait_for("Модель / серия · Scania")
    reveal("G-серия", exact=True)
    tap("G-серия", exact=True)
    reveal_guided_year("2011", True, click=True)
    wait_for("Комплектация · G-серия / 2011")
    reveal("G", exact=True)
    tap("G", exact=True)
    wait_for("Проверка машины", "Scania · G · 2011")

    # Advanced tools only navigate to SYSTEM. No read is started, and this
    # scenario never grants Bluetooth permission or presses a read action.
    tap("Дополнительно", exact=True)
    wait_for("Дополнительно", "Настройки подключения")
    tap("Настройки подключения", exact=True)
    wait_for("Настройки подключения", "Найти грузовик по модели")
    tap("Настройки", exact=True)
    reveal("Технический раздел", exact=True)
    tap("Технический раздел", exact=True)
    tap("Диагностика", exact=True)
    reveal("Инструменты диагностики", exact=True)
    tap("Инструменты диагностики", exact=True)
    wait_for("Чтение через Autocom")
    reveal("По блокам", exact=True)
    tap("По блокам", exact=True)
    wait_for("Выберите систему", "Двигатель")
    tap("Двигатель", exact=True)
    wait_for("Чтение через Autocom", "Сменить блок")
    tap("Об ЭБУ", exact=True)
    wait_for("Scania · G · 2011", "Сведения из ответов ЭБУ")

    completed = []
    entries = (
        ("11m-sae-identity-disabled", "Идентификация ЭБУ J1939"),
        ("11n-sae-calibration-disabled", "Калибровки ЭБУ · ID и CVN J1939"),
        ("11o-sae-readiness-disabled", "Готовность диагностики J1939"),
    )
    for name, title in entries:
        # Exact-action reveal requires an enabled control. Check readable
        # bounds independently, including for a disabled button.
        reveal_narrow_tile(title)
        frame = hierarchy()
        root, _ = frame
        if exact_clickable_enabled(root, title) is not False:
            raise RuntimeError(f"SAE metadata action must be disabled without an adapter: {title!r}")
        completed.append(save(output, name, title, exact_labels=(title,),
                              forbidden=("Отменить чтение",), reveal_contract=lambda: frame))

    tap("Главная", exact=True)
    wait_for("Подключение", "База ошибок")
    return completed


SAE_ROUTE_LABEL = "Scania · SAE J1939 отдельно"
SAE_ROUTE_NOTE = ("Фирменное чтение и SAE J1939 независимы. Для SAE выберите только "
                  "подтверждённый по документации маршрут; фирменный профиль не переносится.")
SAE_EXPERIMENT_NOTE = "SAE J1939 · эксперимент. Подтвердите схему и кабель; ответы ЭБУ пока не проверены."


def sae_route_action(root, *, scania_context=False):
    """Reveal the offline Scania SAE control AND its following note, not a
    clipped semantic label at the bottom of the Android 35 viewport."""
    view = s6_block_view(root)
    if view is None:
        return None
    _, box, nodes = view
    left, top, right, bottom = box
    inset = max(4, (bottom-top)//30)
    routes = [n for n in nodes if n.get("text") == SAE_ROUTE_LABEL]
    notes = [n for n in nodes if n.get("text") == SAE_ROUTE_NOTE]
    warnings = [n for n in nodes if n.get("text") == SAE_EXPERIMENT_NOTE]
    if len(routes)>1 or len(notes)>1 or len(warnings)>1:
        return None
    if not routes:
        # These notes are shared by manufacturers. Require an exact Scania
        # summary now or a previously validated Scania anchor in this same
        # bounded reveal; a generic note alone must never start scrolling.
        if not scania_context and not any(n.get("text")=="Scania · G · 2011" for n in nodes):
            return None
        if notes:
            return s6_step(box, reverse=True)
        return s6_step(box) if warnings else None
    if exact_clickable_enabled(root, SAE_ROUTE_LABEL) is not False:
        return None
    label = routes[0]
    owners = {child:parent for parent in root.iter("node") for child in parent}
    card = owners.get(label)
    while card is not None and card.get("package") == PACKAGE and card.get("clickable") != "true":
        card = owners.get(card)
    card_box = bounds(card) if card is not None and card.get("package") == PACKAGE else None
    label_box = bounds(label)
    if not card_box or not label_box:
        return None
    if any(b[0]<left or b[2]>right for b in (card_box,label_box)):
        return None
    card_high = card_box[1]<top+inset or label_box[1]<top+inset
    card_low = card_box[3]>bottom-inset or label_box[3]>bottom-inset
    if not notes:
        # A clipped/low card followed by the note is a known ordered
        # target. A high isolated card with no following note is ambiguous.
        return s6_step(box) if not card_high and (card_low or card_box[3]>(top+bottom)//2) else None
    note_box = bounds(notes[0])
    if not note_box or note_box[0]<left or note_box[2]>right or note_box[1]<card_box[3]:
        return None
    high = card_high or note_box[1]<top+inset
    low = card_low or note_box[3]>bottom-inset
    if high and low:
        return None
    if high or low:
        return s6_step(box, reverse=high)
    return ("ready",)


def reveal_sae_route_note(first=None, *, scania_context=False):
    for attempt in range(10):
        root, raw = first if attempt==0 and first is not None else hierarchy()
        action = sae_route_action(root, scania_context=scania_context)
        if action and action[0] == "ready":
            return root, raw
        if action is None:
            scania_context = False
            # Brief Compose transition is allowed, but never a gesture
            # without a positively identified offline route/anchor.
            if attempt < 2:
                time.sleep(.5)
                continue
            raise RuntimeError("Offline Scania SAE route and note not safely identifiable")
        # A non-None action is tied to a validated exact current or earlier
        # Scania anchor in this reveal. It never authorizes tapping.
        scania_context = True
        if attempt < 9:
            _,x,start,end = action
            adb("shell","input","swipe",str(x),str(start),str(x),str(end),"650")
            time.sleep(.5)
    raise RuntimeError("Unable to fully reveal Scania SAE route and independence note")



def validate_guided_sae_review(root):
    """The preceding actual customer review must prove exact Scania and SAE."""
    own=[n for n in root.iter("node") if n.get("package")==PACKAGE and point(n)]
    texts=[n.get("text","") for n in own]
    required=("Проверка машины","Scania · G · 2011","Универсальная SAE J1939")
    if any(texts.count(t)!=1 for t in required) or "Фирменная диагностика" in texts or "Отдельные блоки" in texts or "Настройки подключения" in texts:
        raise RuntimeError("Not the exact guided Scania SAE review")
    assert_guided_viewport(root,("Читать машину",))
    if exact_clickable_enabled(root,"Дополнительно") is not True:
        raise RuntimeError("Secondary menu not actionable from exact SAE review")


def guided_sae_technical_action(root, *, summary_seen=False):
    """Only the verified review-to-technical transition can reveal the
    selected vehicle's lower SAE route; never substitute a different vehicle.
    """
    view=s6_block_view(root)
    if view is None:
        return None
    _,box,nodes=view
    texts=[n.get("text","") for n in nodes]
    if sae_route_action(root,scania_context=summary_seen) is not None:
        return ("handoff",)
    # If the existing route/notice validator refuses a visible target,
    # do not bypass its actual disabled, order, duplicate or geometry checks.
    if any(t in texts for t in (SAE_ROUTE_LABEL,SAE_ROUTE_NOTE,SAE_EXPERIMENT_NOTE)):
        return None
    if texts.count("Scania · G · 2011")==1:
        return s6_step(box)
    # Actual #2234 starts at the top after entering technical details.
    # Require the explicit selected mode and the known technical controls.
    selected_mode=texts.count("✓ SAE J1939")==1 and exact_clickable_enabled(root,"✓ SAE J1939") is True
    quick=texts.count(QUICK_TRUCK_SEARCH)==1 and exact_clickable_enabled(root,QUICK_TRUCK_SEARCH) is True
    if selected_mode and quick and any(t in texts for t in ("Настройки подключения","Тягач / грузовик","1. Марка грузовика")):
        return s6_step(box)
    # During the short reveal the title/mode can scroll away. Only positive
    # exact vehicle selection controls from the known form may continue.
    make=texts.count("Scania")==1 and exact_clickable_enabled(root,"Scania") is True
    series=texts.count("G-серия")==1 and exact_clickable_enabled(root,"G-серия") is True
    variant=texts.count("Комплектация: G")==1
    year=texts.count("2011")==1 and exact_clickable_enabled(root,"2011") is True
    years=[n.get("text","") for n in nodes if re.fullmatch(r"[0-9]{4}",n.get("text","")) and
           exact_clickable_enabled(root,n.get("text","")) is True]
    if years and years!=["2011"]:
        return None
    if (make and ("1. Марка грузовика" in texts or series)) or (series and variant) or (variant and year):
        return s6_step(box)
    return None


def reveal_guided_sae_route_note(review_root):
    validate_guided_sae_review(review_root)
    summary_seen=False
    for attempt in range(13):
        root,raw=hierarchy()
        view=s6_block_view(root)
        if view is not None:
            summary_seen=summary_seen or any(n.get("text")=="Scania · G · 2011" for n in view[2])
        action=guided_sae_technical_action(root,summary_seen=summary_seen)
        if action and action[0]=="handoff":
            return reveal_sae_route_note((root,raw),scania_context=summary_seen)
        if action is None:
            if attempt<2:
                time.sleep(.5)
                continue
            raise RuntimeError("Exact guided Scania SAE technical form not safely identifiable")
        if attempt<12:
            _,x,start,end=action
            adb("shell","input","swipe",str(x),str(start),str(x),str(end),"650")
            time.sleep(.5)
    raise RuntimeError("Unable to reach exact Scania SAE route from technical form")


def tap(label, *, exact=False):
    root, _ = reveal(label, exact=exact)
    if exact:
        pos = exact_action_point(root, label)
        if pos is None:
            raise RuntimeError(f"No unique enabled tap target: {label}")
        x, y = pos
        adb("shell", "input", "tap", str(x), str(y))
        return
    candidates = []
    for node in root.iter("node"):
        text = node.get("text", "")
        desc = node.get("content-desc", "")
        pos = point(node)
        if pos and node.get("package") == PACKAGE and (label in text or label in desc):
            exact = text == label or desc == label
            candidates.append((not exact, node.get("clickable") != "true", pos))
    if not candidates:
        raise RuntimeError(f"No visible tap target: {label}")
    _, _, (x, y) = sorted(candidates)[0]
    adb("shell", "input", "tap", str(x), str(y))

def selected_vehicle_action(root, expected, year):
    """Resolve an exact vehicle or reveal its read action in the same viewport.

    Android can clip the selected summary or even the year control at the
    bottom of a normal ScrollView. Never accept a screen without a real read
    action; before any scroll, require an exact summary OR the independently
    selected make, model and year controls in their ordered vehicle form.
    """
    def visible(node, label):
        return (node.get("package") == PACKAGE and point(node) and
                label in (node.get("text"), node.get("content-desc")))

    # Mixed-root overlays are not the normal app form.
    if any(n.get("package") != PACKAGE for n in root.findall("node")):
        return None
    parts = expected.rsplit(" · ", 2)
    if len(parts) != 3 or parts[2] != year or not re.fullmatch(r"[0-9]{4}", year):
        return None
    make, model, _ = parts
    nodes = list(root.iter("node"))
    summaries = [n for n in nodes if n.get("package") == PACKAGE and point(n) and
                 re.fullmatch(r"[^·]+ · [^·]+ · [0-9]{4}", n.get("text", ""))]
    summary = [n for n in nodes if visible(n, expected)]
    if len(summary) > 1 or (summaries and (len(summaries) != 1 or summaries[0] not in summary)):
        return None
    year_pos = exact_action_point(root, year)
    if year_pos is None or exact_clickable_enabled(root, year) is not True:
        return None
    # If vehicle-field headings are visible, their selected controls must
    # agree with the requested vehicle even when the summary is visible.
    fields = (("1. Марка грузовика",), make), (("2. Серия / модель", "2. Модель / семейство"), model)
    for headings, value in fields:
        if any(visible(n, h) for n in nodes for h in headings):
            if exact_action_point(root, value) is None or exact_clickable_enabled(root, value) is not True:
                return None
    if (len(summary) == 1 and exact_clickable_enabled(root, "Читать машину") is True and
            exact_action_point(root, "Читать машину") is not None):
        return ("ready",)
    # A visible but non-actionable read button is not a scrolling problem.
    if any(visible(node, "Читать машину") for node in nodes):
        return None
    selected = largest_app_scroll_viewport(root)
    if not selected:
        return None
    viewport, (left, top, right, bottom) = selected
    viewport_nodes = list(viewport.iter("node"))
    def inside(pos):
        return pos is not None and left < pos[0] < right and top < pos[1] < bottom
    if not any(visible(n, year) for n in viewport_nodes) or not inside(year_pos):
        return None
    span = bottom-top
    if span < 24 or right-left < 24:
        return None
    if summary:
        if summary[0] not in viewport_nodes:
            return None
    else:
        # Summary lies below the fold only if the three exact selected fields
        # visibly occupy the ordered vehicle form and the year is near its bottom.
        positions = []
        for headings, value in (*fields, (("3. Год выпуска",), year)):
            owners = [n for n in viewport_nodes if any(visible(n,h) for h in headings)]
            values = [n for n in viewport_nodes if visible(n,value)]
            pos = exact_action_point(root,value)
            if (len(owners) != 1 or len(values) != 1 or not inside(point(owners[0])) or
                    not inside(pos) or exact_clickable_enabled(root,value) is not True):
                return None
            positions.extend((point(owners[0])[1], pos[1]))
        if positions != sorted(set(positions)):
            return None
        # The exact read safety notice follows the selected year and can fill
        # the remaining viewport, leaving the summary/read button below it.
        # This is a second positive anchor, not permission to scroll a form
        # with just an arbitrary high year. Main da91 Android35 reproduced it.
        safety_text = ("Перед чтением остановите машину, включите стояночный тормоз, выключите двигатель. "
                       "Проверьте подключение и зажигание по инструкции. Отключите другие сканеры.")
        notices = [n for n in viewport_nodes if visible(n, safety_text)]
        safety_at_bottom = False
        if len(notices) == 1 and inside(point(notices[0])):
            _, notice_top, _, notice_bottom = bounds(notices[0])
            safety_at_bottom = (year_pos[1] < notice_top and
                                bottom-span//12 <= notice_bottom <= bottom)
        # MAN's optional X200 note can occupy the remaining space below
        # the safety notice. This only reveals the current form, never taps it.
        if make == "MAN" and model in ("TGX", "TGS") and len(notices) == 1:
            cable_notes = [n for n in viewport_nodes if n.get("package")==PACKAGE and
                           n.get("text", "").startswith("Только X200 на 16 контактов.") and
                           inside(point(n))]
            if len(cable_notes) == 1 and inside(point(notices[0])):
                _, y1, _, y2 = bounds(notices[0])
                _, y3, _, y4 = bounds(cable_notes[0])
                safety_at_bottom = safety_at_bottom or (
                    year_pos[1] < y1 < y2 <= y3 < y4 and bottom-span//12 <= y4 <= bottom)
        if year_pos[1] < top+span*3//4 and not safety_at_bottom:
            return None
    x, center = (left+right)//2, (top+bottom)//2
    step = max(4, span*22//100)
    return ("swipe", x, center+step//2, center-step//2)


def choose_vehicle_variant_if_shown(make, model, year):
    # Some exact search choices share a series; never substitute their sibling.
    expected = f"{make} · {model} · {year}"
    deadline = time.monotonic() + 35
    scrolls = 0
    while time.monotonic() < deadline:
        root, _ = hierarchy()
        labels = [node.get("text", "") for node in root.iter("node") if node.get("package") == PACKAGE]
        if any(label.startswith("Комплектация · ") for label in labels):
            reveal(model, exact=True)
            tap(model, exact=True)
            return
        action = selected_vehicle_action(root, expected, year)
        if action and action[0] == "ready":
            return
        if action and action[0] == "swipe":
            if scrolls == 4:
                break
            _, x, start, end = action
            adb("shell", "input", "swipe", str(x), str(start), str(x), str(end), "650")
            scrolls += 1
        time.sleep(.5)
    raise RuntimeError(f"Vehicle year did not resolve to a selection for {model!r}")

def back():
    adb("shell", "input", "keyevent", "4")

def launch():
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-n", PACKAGE + "/.MainActivity")

def assert_screen_contract(root, name, *, forbidden=(), exact_labels=(), enabled_actions=()):
    observed = labels(root)
    for word in forbidden:
        if word in observed:
            raise RuntimeError(f"Unexpected label {word!r} in {name}")
    for label in exact_labels:
        matches = [node for node in root.iter("node") if node.get("package")==PACKAGE and
                   point(node) and label in (node.get("text"),node.get("content-desc"))]
        if len(matches)!=1:
            raise RuntimeError(f"Missing unique exact visible label {label!r} in {name}")
    for label in enabled_actions:
        if exact_clickable_enabled(root,label) is not True:
            raise RuntimeError(f"Missing unique enabled action {label!r} in {name}")



def assert_guided_viewport(root, actions, *, disabled=()):
    """The customer flow must show its primary controls without scrolling.
    One app-owned Back control only; no offscreen or clipped primary buttons.
    """
    top_nodes=root.findall("node")
    if len(top_nodes)!=1 or top_nodes[0].get("package")!=PACKAGE:
        raise RuntimeError("Guided screen is not one app window")
    outer=bounds(top_nodes[0])
    if not outer:
        raise RuntimeError("Guided screen has no visible app bounds")
    viewport=largest_app_scroll_viewport(root)
    box=viewport[1] if viewport else outer
    left,top,right,bottom=box
    owners={child:parent for parent in root.iter("node") for child in parent}
    def owner(node):
        while node is not None and node.get("package")==PACKAGE:
            if node.get("clickable")=="true":
                return node
            node=owners.get(node)
        return None
    back_owners=set()
    for node in root.iter("node"):
        if node.get("package")!=PACKAGE or not point(node):
            continue
        if node.get("text")=="‹ Назад" or node.get("content-desc")=="Назад":
            card=owner(node)
            if card is not None and card.get("enabled")=="true":
                back_owners.add(card)
    if len(back_owners)!=1:
        raise RuntimeError("Guided screen must show exactly one enabled Back control")
    for title in actions:
        nodes=[n for n in root.iter("node") if n.get("package")==PACKAGE and point(n)
               and title in (n.get("text"),n.get("content-desc"))]
        if len(nodes)!=1 or exact_clickable_enabled(root,title) is not (title not in disabled):
            raise RuntimeError(f"Missing or incorrectly enabled guided action {title!r}")
        card=owner(nodes[0])
        b=bounds(card) if card is not None else None
        label_box=bounds(nodes[0])
        if not b or not label_box or any(x[0]<left or x[1]<top or x[2]>right or x[3]>bottom for x in (b,label_box)):
            raise RuntimeError(f"Guided action clipped or outside viewport: {title!r}")


def assert_guided_hero_balance(root, actions, *, review=False, disabled=()):
    """Portrait product acceptance: reject the earlier tiny top-stack design.
    Existing exact enabled and unclipped action checks are still required.
    Relative geometry, not one device's pixel coordinates, is the contract.
    """
    primary="Читать всю машину" if "Читать всю машину" in actions else "Читать машину"
    required=(primary,"Дополнительно") if review else tuple(actions)
    assert_guided_viewport(root,required,disabled=disabled)
    outer=bounds(root.findall("node")[0])
    left,top,right,bottom=outer
    height=bottom-top
    width=right-left
    # Short landscape or unusually tall windows use the regular access/scroll
    # contract; this visual proportion is intended for ordinary phones.
    if height < width*1.35 or height > width*2.35:
        return
    parents={child:parent for parent in root.iter("node") for child in parent}
    boxes=[]
    for label in required:
        matches=[n for n in root.iter("node") if n.get("package")==PACKAGE and point(n)
                 and label in (n.get("text"),n.get("content-desc"))]
        if len(matches)!=1:
            raise RuntimeError(f"Hero action must be unique: {label!r}")
        node=matches[0]
        while node is not None and node.get("clickable")!="true":
            node=parents.get(node)
        b=bounds(node) if node is not None else None
        if not b:
            raise RuntimeError(f"Hero action has no bounds: {label!r}")
        boxes.append(b)
    if len(boxes)!=2 or boxes[0][3]>boxes[1][1]:
        raise RuntimeError("Hero actions must be separate, ordered and nonoverlapping")
    first,second=boxes
    if review:
        c=(first[1]+first[3])/2
        if not (.50*height <= c-top <= .83*height and
                first[3]-first[1]>=.09*height and first[2]-first[0]>=.76*width):
            raise RuntimeError("Review CTA is not a prominent lower-middle portrait action")
    else:
        area=sum(b[3]-b[1] for b in boxes)
        center=(first[1]+second[3])/2
        if not (area>=.50*height and .41*height<=center-top<=.67*height):
            raise RuntimeError("Mode panels do not occupy a balanced portrait viewport")


def guided_ready(*expected, actions=()):
    root,raw=wait_for(*expected)
    assert_guided_viewport(root,actions)
    if tuple(actions)==("Фирменная диагностика","Универсальная SAE J1939"):
        assert_guided_hero_balance(root,actions)
    elif "Проверка машины" in expected and ("Читать машину" in actions or "Читать всю машину" in actions):
        assert_guided_hero_balance(root,actions,review=True)
    return root,raw


def oem_review_frame():
    return guided_ready("Проверка машины", "Scania · G · 2011", "Фирменная диагностика",
                        "Читать всю машину", "Выбрать блок", "Дополнительно",
                        actions=("Читать всю машину", "Выбрать блок", "Дополнительно"))


def offline_oem_index():
    engine = "Двигатель EMS S6 · 00"
    root, raw = wait_for("Блоки машины", engine)
    if exact_clickable_enabled(root, engine) is not False:
        raise RuntimeError("Offline OEM engine card must remain disabled in separate block list")
    return root, raw


def save(output, name, *expected, forbidden=(), exact_labels=(), enabled_actions=(), reveal_contract=None):
    # Reuse the exact fresh hierarchy which passed the viewport contract.
    root, raw = reveal_contract() if reveal_contract else wait_for(*expected)
    if not all(word in labels(root) for word in expected):
        raise RuntimeError(f"Missing screen labels {expected!r} in {name}")
    assert_screen_contract(root,name,forbidden=forbidden,exact_labels=exact_labels,enabled_actions=enabled_actions)
    png = adb("exec-out", "screencap", "-p")
    if not png.startswith(b"\x89PNG\r\n\x1a\n"):
        raise RuntimeError("Invalid screenshot")
    (output / (name + ".png")).write_bytes(png)
    (output / (name + ".xml")).write_bytes(raw)
    return name


SCAN_PREVIEW_MARKER = "ДЕМО · без подключения"
SCAN_PREVIEW_FORBIDDEN = ("Читать машину", "Читать всю машину", "Выбрать блок", "Начать чтение", "Разрешить Bluetooth",
                          "Подключить Autocom", "Повторить чтение машины", "Читать блок",
                          "Прочитать снова", "Проверить связь", "Удалить ошибки")


def scan_preview_labels(root):
    """Only the fixed, debug-only Compose fixture may be scrolled here."""
    nodes = [node for node in root.iter("node") if node.get("package") == PACKAGE and point(node)]
    if sum(node.get("text") == SCAN_PREVIEW_MARKER for node in nodes) != 1:
        raise RuntimeError("Missing visible Mini scan demo marker")
    assert_screen_contract(root, "scan preview", forbidden=SCAN_PREVIEW_FORBIDDEN)
    return " ".join(" ".join((node.get("text", ""), node.get("content-desc", ""))) for node in nodes)


def tap_scan_preview(label, expected, *, forbidden=()):
    """Revalidate the offline fixture and the particular control on every tap."""
    controls = ("Все 8", "Оснащение", "С ошибками 7")
    engine = "Двигатель EMS S6"
    if label not in (controls[1], controls[2], engine):
        raise RuntimeError("Unknown demo control")
    required = ("Не подключён", "Результаты опроса", *controls, expected)
    root, _ = wait_for(SCAN_PREVIEW_MARKER, *required)
    visible = scan_preview_labels(root)
    if (any(node.get("package") != PACKAGE for node in root.findall("node"))
            or not all(word in visible for word in required)
            or any(word in visible for word in forbidden)):
        raise RuntimeError("Unexpected Mini demo screen")
    pos = exact_action_point(root, label)
    if not pos or exact_clickable_enabled(root, label) is not True:
        raise RuntimeError(f"No unique enabled demo control: {label}")
    adb("shell", "input", "tap", str(pos[0]), str(pos[1]))


def demo_fault_frame(*expected, forbidden=()):
    frame = wait_for(SCAN_PREVIEW_MARKER, *expected)
    root = frame[0]
    visible = scan_preview_labels(root)
    if (len(root.findall("node")) != 1 or root.find("node").get("package") != PACKAGE
            or not all(word in visible for word in expected)
            or any(word in visible for word in forbidden)):
        raise RuntimeError("Unexpected Mini fault demo screen")
    return frame


def tap_demo_fault(label):
    """Only the fixed second demo record and its Next button are actionable."""
    for step in range(4):
        if label == "Демо-код 1001":
            root, _ = demo_fault_frame("К списку блоков", "Демо-код", forbidden=("Карточка ошибки",))
        elif label == "Следующая":
            root, _ = demo_fault_frame("Карточка ошибки", "Демо-код 1001", "2 из 9")
        else:
            raise RuntimeError("Unknown fault demo action")
        action = exact_action_point(root, label)
        if action and exact_clickable_enabled(root, label) is True:
            adb("shell", "input", "tap", str(action[0]), str(action[1]))
            return
        # A visible but ambiguous or disabled action cannot be fixed by swiping.
        viewport = largest_app_scroll_viewport(root)
        if step == 3 or not viewport or label in labels(root):
            raise RuntimeError(f"No unique enabled demo fault control: {label}")
        _, x, y1, y2 = s6_step(viewport[1])
        adb("shell", "input", "swipe", str(x), str(y1), str(y2), "500")
        time.sleep(.5)


def capture_demo_fault(output, stem):
    engine = "Двигатель EMS S6"
    tap_demo_fault("Демо-код 1001")
    expected = ("Карточка ошибки", engine, "Демо-код 1001", "2 из 9",
                "Описание", "Предыдущая", "Следующая")
    frame = demo_fault_frame(*expected)
    screen = save(output, stem + "-fault", SCAN_PREVIEW_MARKER, *expected,
                  forbidden=SCAN_PREVIEW_FORBIDDEN + ("Демо-код 1000", "Демо-код 1002"),
                  enabled_actions=("Предыдущая", "Следующая"), reveal_contract=lambda: frame)
    tap_demo_fault("Следующая")
    demo_fault_frame("Карточка ошибки", engine, "Демо-код 1002", "3 из 9",
                     forbidden=("Демо-код 1001",))
    back()
    root, _ = demo_fault_frame("К списку блоков", "Демо-код 1001", forbidden=("Карточка ошибки",))
    if exact_clickable_enabled(root, "Демо-код 1001") is not True:
        raise RuntimeError("Back did not restore the selected demo list")
    return screen


def capture_scan_preview_filters(output, stem):
    engine = "Двигатель EMS S6"
    missing = "Возможная комплектация"
    tap_scan_preview("Оснащение", engine)
    frame = wait_for(SCAN_PREVIEW_MARKER, missing, "С ошибками 7")
    if missing not in scan_preview_labels(frame[0]):
        raise RuntimeError("No visible equipment options in Mini demo")
    screens = [save(output, stem + "-missing", SCAN_PREVIEW_MARKER, missing,
                    forbidden=SCAN_PREVIEW_FORBIDDEN + (engine, "Ответил · есть коды"),
                    reveal_contract=lambda: frame)]
    tap_scan_preview("С ошибками 7", missing, forbidden=(engine,))
    tap_scan_preview(engine, engine, forbidden=(missing,))
    detail = ("К списку блоков", engine, "Демо-код 1000")
    frame = wait_for(SCAN_PREVIEW_MARKER, *detail)
    visible = scan_preview_labels(frame[0])
    if not all(word in visible for word in detail):
        raise RuntimeError("Missing engine details in Mini demo")
    screens.append(save(output, stem + "-engine", SCAN_PREVIEW_MARKER, *detail,
                        forbidden=SCAN_PREVIEW_FORBIDDEN + ("Все 8", missing),
                        enabled_actions=("К списку блоков",), reveal_contract=lambda: frame))
    screens.append(capture_demo_fault(output, stem))
    return screens


def capture_equipment_preview(output):
    """Fixed, offline debug examples only. Never interact with an actual read."""
    screens = []
    for case in ("core", "short"):
        adb("shell", "am", "force-stop", PACKAGE)
        adb("shell", "am", "start", "-n", PACKAGE + "/.MainActivity",
            "--ez", "mini_ui_scan_preview", "true", "--es", "mini_ui_equipment", case)
        if case == "core":
            expected = ("Важно · проверьте основные блоки", "Без ответа — Двигатель")
            frame = demo_fault_frame(*expected, forbidden=("Двигатель EMS S6",))
            screens.append(save(output, "17-core-warning", SCAN_PREVIEW_MARKER, *expected,
                                forbidden=SCAN_PREVIEW_FORBIDDEN, reveal_contract=lambda: frame))
        else:
            code = "Демо-код 1200"
            root, _ = demo_fault_frame("К списку блоков", "Комбинация приборов", code,
                                       forbidden=("Карточка ошибки", "Что делать"))
            action = exact_action_point(root, code)
            if not action or exact_clickable_enabled(root, code) is not True:
                raise RuntimeError("Demo instrument error is not actionable")
            adb("shell", "input", "tap", str(action[0]), str(action[1]))
            time.sleep(.8)
            expected = (code, "Описание", "Что делать", "Открыть карточку")
            frame = demo_fault_frame(*expected, forbidden=("Карточка ошибки",))
            screens.append(save(output, "18-inline-error", SCAN_PREVIEW_MARKER, *expected,
                                forbidden=SCAN_PREVIEW_FORBIDDEN, enabled_actions=("Открыть карточку",),
                                reveal_contract=lambda: frame))
    return screens


def saved_preview_frame(*expected, query=None, action=None):
    """Keep the marker, field and action in one app window, even with an IME."""
    root, raw = wait_for(SCAN_PREVIEW_MARKER, *expected)
    # Back can expose a stale fault dialog for a frame. It has the same
    # engine and code as the result, but it is never a search destination.
    if query and "Карточка ошибки" in labels(root):
        root, raw = wait_for(SCAN_PREVIEW_MARKER, "Код или название блока", *expected)
        if "Карточка ошибки" in labels(root):
            raise RuntimeError("The saved fault is still open")
    candidates = []
    keyboards = []
    assert_screen_contract(root, "saved preview", forbidden=SCAN_PREVIEW_FORBIDDEN)
    for window in root.findall("node"):
        package = window.get("package")
        if package in ("com.google.android.inputmethod.latin", "com.android.inputmethod.latin"):
            if not bounds(window):
                raise RuntimeError("Unknown keyboard bounds")
            keyboards.append(bounds(window))
            continue
        if package != PACKAGE or any(n.get("package") != PACKAGE and point(n) for n in window.iter("node")):
            raise RuntimeError("Foreign window over saved preview")
        if not any(n.get("text") == SCAN_PREVIEW_MARKER and point(n) for n in window.iter("node")):
            continue
        visible = scan_preview_labels(window)
        if all(word in visible for word in expected):
            candidates.append(window)
    if len(candidates) != 1:
        raise RuntimeError("Missing or ambiguous saved demo window")
    window = candidates[0]
    if query is not None:
        fields = [n for n in window.iter("node") if n.get("class") == "android.widget.EditText" and point(n)]
        if (len(fields) != 1 or fields[0].get("enabled") != "true" or fields[0].get("password") == "true"
                or fields[0].get("text") != query or (not query and fields[0].get("focused") != "true")):
            raise RuntimeError("Unexpected saved archive search value or focus")
    pos = None
    if action:
        pos = exact_action_point(window, action)
        if (not pos or exact_clickable_enabled(window, action) is not True
                or any(x1 <= pos[0] < x2 and y1 <= pos[1] < y2 for x1,y1,x2,y2 in keyboards)):
            raise RuntimeError("Saved demo action is unavailable or covered")
    return (window, raw), pos


def capture_saved_preview(output):
    """Read-only archive fixture, including return to the same filtered result."""
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-n", PACKAGE + "/.MainActivity",
        "--ez", "mini_ui_scan_preview", "true", "--es", "mini_ui_equipment", "archive")
    search, engine, code = "Найти код или блок", "Двигатель EMS S6", "Демо-код 1001"
    initial = ("Сохранённое чтение", "Scania · G · 2011", search, engine)
    frame, pos = saved_preview_frame(*initial, action=search)
    screens = [save(output, "19-saved-blocks", SCAN_PREVIEW_MARKER, *initial,
                    enabled_actions=(search,), reveal_contract=lambda: frame)]
    adb("shell", "input", "tap", str(pos[0]), str(pos[1]))
    saved_preview_frame("Код или название блока", query="")
    adb("shell", "input", "text", "1001")
    frame, pos = saved_preview_frame(code, engine, query="1001", action=code)
    screens.append(save(output, "19a-saved-search", SCAN_PREVIEW_MARKER, code, engine,
                        enabled_actions=(code,), reveal_contract=lambda: frame))
    adb("shell", "input", "tap", str(pos[0]), str(pos[1]))
    detail = ("Карточка ошибки", code, "2 из 9", engine, "История")
    frame, _ = saved_preview_frame(*detail)
    screens.append(save(output, "19b-saved-fault", SCAN_PREVIEW_MARKER, *detail,
                        reveal_contract=lambda: frame))
    back()
    saved_preview_frame(code, engine, query="1001", action=code)
    return screens


def capture_scan_preview(output, stem, *, check_filters=False):
    # This launch has no adapter, no permissions, and no diagnostic callbacks.
    adb("shell", "am", "force-stop", PACKAGE)
    adb("shell", "am", "start", "-n", PACKAGE + "/.MainActivity", "--ez", "mini_ui_scan_preview", "true")
    frame = wait_for(SCAN_PREVIEW_MARKER, "Scania · G · 2011", "Результаты опроса")
    seen = ""
    screens = []
    for step in range(7):
        visible = scan_preview_labels(frame[0])
        seen += " " + visible
        if re.search(r"(?<!\d)8\s*(?:/|из)\s*2[67](?!\d)", seen) or any(
                word in seen for word in ("Все 27", "Без ответа 19", "Частичное чтение")):
            raise RuntimeError("Address count shown as actual vehicle inventory")
        if not step:
            screens.append(save(output, stem, SCAN_PREVIEW_MARKER, "Результаты опроса",
                                forbidden=SCAN_PREVIEW_FORBIDDEN, reveal_contract=lambda: frame))
        # A larger font can put the filters and first row below the fold.
        # Verify them across fresh viewports instead of fixing their height.
        if (all(word in seen for word in ("Не подключён", "С кодами", "Прочитано", "Кодов",
                                           "Все 8", "С ошибками 7", "Оснащение"))
                and re.search(r"(?<!\d)39(?!\d)", seen) and re.search(r"(?<!\d)8(?!\d)", seen)
                and ("Двигатель" in visible or "Тормоза" in visible)):
            if step:
                screens.append(save(output, stem + "-blocks", SCAN_PREVIEW_MARKER,
                                    forbidden=SCAN_PREVIEW_FORBIDDEN, reveal_contract=lambda: frame))
            if check_filters:
                screens.extend(capture_scan_preview_filters(output, stem))
            return screens
        viewport = largest_app_scroll_viewport(frame[0])
        if not viewport or step == 6:
            raise RuntimeError("Missing Mini scan summary, filters or block rows: " + seen[:1200])
        _, x, y1, y2 = s6_step(viewport[1])
        adb("shell", "input", "swipe", str(x), str(y1), str(x), str(y2), "500")
        time.sleep(.5)
        frame = hierarchy()
    raise RuntimeError("Mini scan preview did not settle")


SEARCH_MODES=("Автоматический поиск","Ручной поиск")
DRIVER_HIDDEN=("Фирменная диагностика","Универсальная SAE J1939","ISO 15765","Настройки подключения",
               "Технический раздел","Найти грузовик по модели","Выбрать блок","Начать чтение","Без марки и модели")


def capture_modes(output,name,*,master=False):
    modes=SEARCH_MODES if master else SEARCH_MODES[:1]
    frame=wait_for("Диагностика",*modes)
    if master:
        assert_guided_hero_balance(frame[0],modes)
    else:
        assert_guided_viewport(frame[0],modes)
    hidden=() if master else (SEARCH_MODES[1],"Поиск по команде","Справочник блоков")
    return save(output,name,"Диагностика",*modes,exact_labels=modes,enabled_actions=modes,
                forbidden=DRIVER_HIDDEN+hidden+("Разрешить Bluetooth","Читать машину"),reveal_contract=lambda:frame)


def capture_driver(output,stem,*,check_back):
    """No login or adapter. Exercise actual visible controls, never start I/O."""
    completed=[capture_modes(output,stem+"-driver-mode")]
    def screen(suffix,*expected,actions=(),extra=()):
        completed.append(save(output,stem+"-"+suffix,*expected,
                              enabled_actions=actions,forbidden=DRIVER_HIDDEN+extra+("Поиск по команде","Справочник блоков","Поиск по команде Knorr TEBS"),
                              reveal_contract=lambda:guided_ready(*expected,actions=actions)))
    tap(SEARCH_MODES[0],exact=True)
    kinds=("Грузовик","Прицеп / полуприцеп")
    screen("kind",SEARCH_MODES[0],*kinds,actions=kinds)
    tap(kinds[0],exact=True)
    screen("makes","Выберите марку","Поиск марки","Scania")
    tap("Scania",exact=True)
    series="G-серия · 2009–2016"
    screen("series","Scania · модель","Поиск модели",series,actions=(series,),
           extra=("R 300","R 710","G440","G450","Год выпуска · G-серия"))
    tap(series,exact=True)
    # No exact-year or horsepower page between a homogeneous range and the review.
    title="Scania · G · 2009–2016"
    connect="Подключить адаптер"
    wait_for(SEARCH_MODES[0],title)
    reveal(connect,exact=True)
    screen("review",SEARCH_MODES[0],title,connect,actions=(connect,),
           extra=("Выберите исполнение","Поиск точного варианта","Читать машину","Разрешить Bluetooth"))
    if check_back:
        back();wait_for("Scania · модель",series)
        back();wait_for("Выберите марку")
        back();wait_for(*kinds)
        tap(kinds[1],exact=True)
        knorr="Knorr TEBS · чтение ошибок"
        wabco="WABCO TEBS E · проверка связи"
        screen("trailer","Система прицепа",knorr,wabco,actions=(knorr,wabco))
        tap(wabco,exact=True)
        screen("trailer-check",wabco,connect,actions=(connect,),extra=("Читать прицеп","Ошибок нет"))
        back();wait_for("Система прицепа")
        back();wait_for(*kinds)
        back();wait_for(SEARCH_MODES[0])
        back();wait_for("Подключение","Разрешить Bluetooth")
        reveal("Выбрать машину",exact=True)
        tap("Главная");wait_for("Подключение","База ошибок")
    return completed


def capture_master_navigation(output):
    """Separate, opt-in run with an already verified master. No role injection."""
    tap("Ручной поиск",exact=True)
    completed=[]
    modes=("Фирменная диагностика","Универсальная SAE J1939")
    client_hidden=("Автоматически","Найти грузовик по модели","Bluetooth","Способ диагностики",
                   "Разрешить Bluetooth","Справочники и поиск ЭБУ","Технический раздел")
    completed.append(save(output,"11-vehicle","Ручной поиск",*modes,
                          exact_labels=modes,enabled_actions=modes,
                          forbidden=client_hidden+("Без марки и модели","Выбрать марку","Читать машину","Читать всю машину","Выбрать блок"),
                          reveal_contract=lambda:guided_ready("Ручной поиск",*modes,actions=modes)))
    tap(modes[0],exact=True)
    completed.append(save(output,"11-oem-choice",modes[0],"Грузовик","Прицеп / полуприцеп",
                          enabled_actions=("Грузовик","Прицеп / полуприцеп"),
                          forbidden=client_hidden+("Без марки и модели","Поиск марки"),
                          reveal_contract=lambda:guided_ready(modes[0],"Грузовик","Прицеп / полуприцеп",actions=("Грузовик","Прицеп / полуприцеп"))))
    tap("Грузовик",exact=True)
    completed.append(save(output,"11-oem-brands","Выберите марку","Поиск марки","Scania",
                          forbidden=client_hidden+("Годы выбора","Выбрать год"),
                          reveal_contract=lambda:guided_ready("Выберите марку","Поиск марки","Scania")))
    tap("Scania",exact=True)
    completed.append(save(output,"11-oem-models","Модель / серия · Scania","Поиск серии или модели",
                          forbidden=client_hidden+("Серий / моделей:","Вариантов:"),
                          reveal_contract=lambda:guided_ready("Модель / серия · Scania","Поиск серии или модели")))
    reveal("G-серия",exact=True)
    tap("G-серия",exact=True)
    completed.append(save(output,"11-oem-years","Год выпуска · G-серия","2016",
                          forbidden=client_hidden+("Годы выбора · профиль","Поиск серии или модели"),
                          reveal_contract=lambda:guided_ready("Год выпуска · G-серия","2016",actions=("2016",))))
    disabled_root,_=reveal_guided_year("2023",False)
    if exact_clickable_enabled(disabled_root,"2023") is not False:
        raise RuntimeError("Unsupported OEM Scania G 2023 year must remain inactive")
    reveal_guided_year("2011",True,click=True)
    completed.append(save(output,"11-oem-scania-g-variants","Комплектация · G-серия / 2011","Поиск точного варианта",
                          forbidden=client_hidden+("Выберите точную модель. Серия",),
                          reveal_contract=lambda:guided_ready("Комплектация · G-серия / 2011","Поиск точного варианта")))
    reveal("G",exact=True)
    tap("G",exact=True)
    review_hidden=client_hidden+("Выбрать год","Поиск марки","Двигатель EMS S6 · 00",
                                "По каталогу ·","До 27 адресов","SAE J1939: справка",
                                "Подключить адаптер","Настройки подключения","Последний результат")
    completed.append(save(output,"11-oem-scania-g-exact","Проверка машины","Scania · G · 2011",modes[0],
                          "Читать всю машину","Выбрать блок","Дополнительно",exact_labels=("Scania · G · 2011",),
                          forbidden=review_hidden,reveal_contract=oem_review_frame))
    # Browsing the OEM index directly must neither start a read nor insert More into Back.
    tap("Выбрать блок",exact=True)
    completed.append(save(output,"11-oem-block-index-direct","Блоки машины","Двигатель EMS S6 · 00",
                          forbidden=client_hidden+("Читать машину","Читать всю машину","Перед чтением","Начать чтение"),
                          reveal_contract=offline_oem_index))
    back()
    oem_review_frame()
    # Main read alone opens safety preflight. Cancellation never starts TX.
    tap("Читать всю машину",exact=True)
    completed.append(save(output,"11-oem-preflight","Перед чтением","Начать чтение","Отмена",
                          enabled_actions=("Начать чтение","Отмена")))
    tap("Отмена",exact=True)
    wait_for("Проверка машины","Scania · G · 2011")
    # Only after confirming Read does a missing adapter lead to the
    # necessary permission action. Do not grant permission on the emulator.
    tap("Читать всю машину",exact=True);tap("Начать чтение",exact=True)
    completed.append(save(output,"11-oem-review-adapter","Подключение адаптера","Scania · G · 2011","Разрешить Bluetooth",
                          enabled_actions=("Разрешить Bluetooth",),forbidden=("Выбрать машину","Найти Bluetooth-адаптер","Настройки подключения")))
    back();wait_for("Проверка машины","Scania · G · 2011","Читать всю машину","Выбрать блок")
    tap("Дополнительно",exact=True)
    completed.append(save(output,"11-oem-more","Дополнительно","Отдельные блоки","Настройки подключения",
                          enabled_actions=("Отдельные блоки","Настройки подключения"),forbidden=("Читать машину","Читать всю машину")))
    tap("Отдельные блоки",exact=True)
    completed.append(save(output,"11-oem-block-index-expanded","Блоки машины","Двигатель EMS S6 · 00",
                          forbidden=client_hidden+("Читать машину","Читать всю машину"),reveal_contract=offline_oem_index))
    back();wait_for("Дополнительно","Отдельные блоки","Настройки подключения")
    back()
    wait_for("Проверка машины","Читать всю машину","Выбрать блок")
    # Back walks the actual stack, not a jump to a long vehicle form.
    back(); wait_for("Комплектация · G-серия / 2011")
    back(); wait_for("Год выпуска · G-серия")
    back(); wait_for("Модель / серия · Scania")
    back(); wait_for("Выберите марку")
    back(); wait_for(modes[0],"Грузовик")
    back(); wait_for(*modes)
    tap(modes[1],exact=True)
    completed.append(save(output,"11-sae-choice",modes[1],"По марке и модели","Без марки и модели",
                          enabled_actions=("По марке и модели","Без марки и модели"),
                          forbidden=client_hidden+("Прицеп / полуприцеп","Поиск марки"),
                          reveal_contract=lambda:guided_ready(modes[1],"По марке и модели","Без марки и модели",actions=("По марке и модели","Без марки и модели"))))
    tap("По марке и модели",exact=True)
    completed.append(save(output,"11-j1939-brands","Выберите марку","Поиск марки","Volvo",
                          forbidden=client_hidden+("Без марки и модели",),
                          reveal_contract=lambda:guided_ready("Выберите марку","Поиск марки","Volvo")))
    reveal("Scania",exact=True);tap("Scania",exact=True)
    reveal("G-серия",exact=True);tap("G-серия",exact=True)
    reveal_guided_year("2011",True,click=True)
    completed.append(save(output,"11-sae-scania-g-variants","Комплектация · G-серия / 2011","Поиск точного варианта",
                          forbidden=client_hidden+("Эксперимент · подтвердить схему и кабель",),
                          reveal_contract=lambda:guided_ready("Комплектация · G-серия / 2011","Поиск точного варианта")))
    reveal("G",exact=True);tap("G",exact=True)
    completed.append(save(output,"11-sae-scania-g-exact","Проверка машины","Scania · G · 2011",modes[1],"Читать машину",
                          exact_labels=("Scania · G · 2011",),enabled_actions=("Читать машину",),
                          forbidden=review_hidden+("Отдельные блоки","Выбрать блок","Читать всю машину",modes[0]),
                          reveal_contract=lambda:guided_ready("Проверка машины","Scania · G · 2011","Читать машину",actions=("Читать машину",))))
    # Technical form is deliberately reachable only by the secondary link;
    # exercise its existing exact-selection/offline guards separately.
    review_root,_=guided_ready("Проверка машины","Scania · G · 2011","Универсальная SAE J1939",actions=("Читать машину",))
    validate_guided_sae_review(review_root)
    tap("Дополнительно",exact=True)
    completed.append(save(output,"11-sae-more","Дополнительно","Настройки подключения",
                          enabled_actions=("Настройки подключения",),forbidden=("Отдельные блоки","Читать машину")))
    tap("Настройки подключения",exact=True)
    wait_for("Настройки подключения","Найти грузовик по модели")
    completed.append(save(output,"11-sae-scania-g-route",SAE_ROUTE_LABEL,"Фирменное чтение и SAE J1939 независимы",
                          exact_labels=(SAE_ROUTE_LABEL,SAE_ROUTE_NOTE),reveal_contract=lambda:reveal_guided_sae_route_note(review_root)))
    back();wait_for("Дополнительно","Настройки подключения")
    tap("Настройки подключения",exact=True);wait_for("Настройки подключения","Найти грузовик по модели")
    tap("Автоматически")
    reveal_quick_truck_search(click=True)
    tap("Марка или модель")
    adb("shell","input","text","TGX")
    wait_for("MAN · TGX");tap("MAN · TGX")
    reveal_quick_truck_search()
    tap("Выбрать год")
    wait_for("Год выпуска","2023");tap("2023",exact=True)
    choose_vehicle_variant_if_shown("MAN","TGX","2023")
    hidden=("Выбрать блок","Записать ограничение","Справочник CAN",
            "Настроить подключение машины","Ошибок нет","Справочники и поиск ЭБУ")
    reveal("Читать машину",exact=True)
    completed.append(save(output,"11-network-man","MAN · TGX · 2023","Читать машину",
                          forbidden=hidden,exact_labels=("MAN · TGX · 2023",),enabled_actions=("2023","Читать машину")))
    # Explicit technical form remains open; select the next exact vehicle.
    reveal_quick_truck_search(click=True)
    completed.append(save(output,"11a-quick-selection","Поиск грузовика","Марка или модель"))
    tap("Марка или модель");adb("shell","input","text","HD78")
    completed.append(save(output,"11b-search-hd78","Hyundai · HD78"))
    tap("Hyundai · HD78");reveal_quick_truck_search()
    tap("Выбрать год");wait_for("Год выпуска","2023");tap("2023",exact=True)
    choose_vehicle_variant_if_shown("Hyundai","HD78","2023")
    reveal("Читать машину",exact=True)
    completed.append(save(output,"11c-vehicle-actions","Hyundai · HD78 · 2023","Читать машину",
                          forbidden=hidden,exact_labels=("Hyundai · HD78 · 2023",),enabled_actions=("2023","Читать машину")))
    tap("Читать машину",exact=True)
    completed.append(save(output,"11ca-reading","Hyundai · HD78 · 2023","Читать машину",
                          "Подключить Autocom","Причина сохранена в журнале",
                          forbidden=hidden+("Прямое чтение","По блокам")))
    # No hardware attached. Exercise the existing technical tools separately.
    tap("Настройки")
    reveal("Технический раздел")
    tap("Технический раздел")
    tap("Диагностика")
    reveal("По блокам")
    tap("По блокам")
    completed.append(save(output, "11d-systems", "Выберите систему", "Двигатель"))
    tap("Двигатель")
    completed.append(save(output, "11e-engine", "Чтение через Autocom", "Сменить блок", "Двигатель"))
    tap("Ошибки")
    completed.append(save(output, "11h-errors", "Ошибки блока", "Двигатель", "Справочники блока и коды", "Чтение через Autocom"))
    tap("Параметры")
    completed.append(save(output, "11i-parameters", "Снимок J1939 доступен", "Техническая база и параметры", "Чтение через Autocom"))
    tap("Об ЭБУ")
    completed.append(save(output, "11j-identity", "Об ЭБУ", "Сведения из ответов ЭБУ"))
    tap("Сменить блок")
    completed.append(save(output, "11k-block-picker", "Выбор блока", "ABS / EBS"))
    tap("ABS / EBS")
    completed.append(save(output, "11l-brakes", "ABS / EBS", "Сведения из ответов ЭБУ", "Сменить блок"))
    tap("Сменить блок")
    wait_for("Выбор блока", "Двигатель")
    tap("Двигатель")
    wait_for("Сменить блок", "Двигатель")
    tap("Чтение")
    wait_for("Чтение через Autocom")
    reveal("Группа параметров")
    tap("Группа параметров")
    completed.append(save(output, "11f-read-options", "Группы J1939", "Группа или номер PGN"))
    back()
    wait_for("Группа параметров")
    tap("Главная")
    completed.append(save(output, "11g-resume", "Подключение", "Продолжить · Hyundai · HD78", "База ошибок", "Справочники"))
    completed.extend(capture_identity_read_entries(output))
    return completed


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--legacy-smoke", action="store_true",
                        help="Exercise reference and connection UI on the Android 29 emulator")
    parser.add_argument("--master-review",action="store_true",help="Require an existing verified master on a dedicated test emulator")
    args = parser.parse_args()
    if args.master_review and args.legacy_smoke:
        parser.error("Legacy smoke expects a signed-out emulator")
    output = args.output
    output.mkdir(parents=True, exist_ok=True)
    # Fail closed if pointed at any non-emulator or multiple devices.
    devices = adb("devices").decode().splitlines()[1:]
    online = [line.split()[0] for line in devices if line.strip() and line.split()[-1] == "device"]
    if len(online) != 1 or not online[0].startswith("emulator-"):
        raise RuntimeError("Exactly one dedicated Android emulator is required")
    sdk = int(adb("shell", "getprop", "ro.build.version.sdk").decode().strip())
    expected_sdk = 29 if args.legacy_smoke else 35
    if sdk != expected_sdk:
        raise RuntimeError(f"Android {expected_sdk} required; observed API {sdk}")
    completed = []
    try:
        # 360 x 780 dp, default font size, actual system bars.
        adb("shell", "wm", "size", "1080x2340")
        adb("shell", "wm", "density", "480")
        adb("shell", "settings", "put", "system", "font_scale", "1.0")
        launch()
        completed.append(save(output, "01-home", "Подключение", "База ошибок",
                              "Справочники", "Bluetooth", "Адаптер", "Блок машины",
                              "Связь не подтверждена",
                              forbidden=("VCI", "ECU", "Общая диагностика", "Параметры", "Отчёты")))
        if args.legacy_smoke:
            tap("Диагностика")
            completed.append(capture_modes(output,"legacy-01-guided-mode"))
            tap("Автоматический поиск",exact=True)
            completed.append(save(output,"legacy-01-kind","Грузовик","Прицеп / полуприцеп",
                                  enabled_actions=("Грузовик","Прицеп / полуприцеп"),forbidden=DRIVER_HIDDEN))
            back();wait_for(SEARCH_MODES[0])
            back();wait_for("Подключение","База ошибок");tap("Подключение")
            completed.append(save(output, "legacy-02-connection", "Подключение",
                                  "Выбрать машину",
                                  forbidden=("Разрешить Bluetooth","Нет разрешения Bluetooth")))
            # Read-only: never press search, choose hardware or start a session.
            tap("Главная")
            adb("shell", "wm", "size", "960x1920")
            adb("shell", "settings", "put", "system", "font_scale", "1.4")
            launch()
            completed.append(save(output, "legacy-03-narrow-home", "Подключение","Главная","Диагностика",
                                  forbidden=("Bluetooth · нужно разрешение", "Bluetooth подключён")))
            root, _ = hierarchy()
            action = narrow_tile_action(root, "Подключение")
            if not action or action[0] != "ready":
                raise RuntimeError("Legacy home connection action is clipped or off-screen")
            reveal_narrow_tile("База ошибок")
            tap("База ошибок")
            completed.append(save(output, "legacy-04-fault-reference", "Коды грузовиков", "Коды прицепов"))
            (output / "result.json").write_text(json.dumps({
                "status": "passed", "screens": completed, "apiLevel": sdk,
                "scope": "Android 29 emulator; offline UI only; no Bluetooth scans or ECU commands"
            }, ensure_ascii=False, indent=2), encoding="utf-8")
            return
        tap("База ошибок")
        completed.append(save(output, "02-fault-database", "Коды грузовиков", "Коды прицепов"))
        tap("Коды грузовиков")
        completed.append(save(output, "03-truck-code-reference", "Поиск по названию семейства"))
        back()
        wait_for("Коды грузовиков", "Коды прицепов")
        tap("Коды прицепов")
        completed.append(save(output, "04-trailer-code-reference", "Поиск по названию семейства"))
        back()
        wait_for("Коды грузовиков", "Коды прицепов")
        back()
        wait_for("Подключение", "Справочники")
        tap("Справочники")
        guide = "Разъёмы, кабели и подключение"
        parts = "Артикулы ЭБУ грузовиков"
        extra = "Разъёмы и каталоги · ещё"
        # The compact menu must not make an offline reference a flat list.
        completed.append(save(output, "05-reference-home", "По машине", "По блоку управления",
                              extra, forbidden=(guide, parts)))
        tap("По машине")
        completed.append(save(output, "05a-reference-by-vehicle", "Энциклопедия · по машинам"))
        back()
        wait_for("По машине", "По блоку управления")
        tap("По блоку управления")
        completed.append(save(output, "05b-reference-by-ecu", "Энциклопедия · по блокам"))
        back()
        wait_for("По машине", "По блоку управления")
        tap(extra)
        wait_for("Свернуть: разъёмы и каталоги")
        reveal(parts)
        completed.append(save(output, "05c-reference-parts", parts))
        tap(guide)
        completed.append(save(output, "06-connection-guide", "Разъёмы и подключение", "Кабели по производителям"))
        back()
        # A dialog can be recreated on Back. Open the bounded disclosure only
        # if it needs opening; never skip checking that the route links exist.
        root, _ = wait_for("По машине", "По блоку управления")
        if extra in labels(root):
            tap(extra)
        reveal(parts)
        tap(parts)
        completed.append(save(output, "07-part-catalog", "Поиск по артикулу ЭБУ", "Артикул"))
        back()
        wait_for("По машине", "По блоку управления")
        back()
        wait_for("Подключение")
        tap("История")
        completed.append(save(output, "08-history", "Последние диагностики", "Записи параметров",
                              forbidden=("Статистика Bluetooth", "Ручной поиск", "Очистить журнал")))
        tap("Журнал диагностики",exact=True)
        completed.append(save(output, "08b-history-journal", "Журнал диагностики", "Статистика Bluetooth",
                              enabled_actions=("Статистика Bluetooth",)))
        back()
        wait_for("Последние диагностики")
        tap("Записи параметров",exact=True)
        completed.append(save(output, "08c-history-parameters", "Записи параметров", "Обновить список"))
        back()
        wait_for("Последние диагностики")
        tap("Настройки",exact=True)
        completed.append(save(output, "09-settings", "Адаптер и Bluetooth", "Личный кабинет",
                              forbidden=() if args.master_review else ("Технический раздел","Ручной поиск")))
        tap("Техническая база",exact=True)
        completed.append(save(output,"09a-settings-data","Техническая база","База ошибок",
                              enabled_actions=("База ошибок",)))
        back()
        wait_for("Адаптер и Bluetooth")
        tap("О приложении",exact=True)
        completed.append(save(output,"09b-settings-app","О приложении","О разработчике","Источники данных"))
        back()
        wait_for("Адаптер и Bluetooth")
        tap("Адаптер и Bluetooth",exact=True)
        wait_for("Найти Bluetooth-адаптер")
        back()
        wait_for("Адаптер и Bluetooth")
        tap("Главная");wait_for("Подключение","База ошибок")
        tap("Диагностика")
        completed.append(capture_modes(output,"10-direct-guided-mode",master=args.master_review))
        back();wait_for("Подключение","База ошибок");tap("Подключение")
        completed.append(save(output, "10-connection", "Подключение", "Найти Bluetooth-адаптер",
                              "Разрешить Bluetooth","Выбрать адаптер вручную"))
        root,_=wait_for("Разрешить Bluetooth","Найти Bluetooth-адаптер")
        if exact_clickable_enabled(root,"Разрешить Bluetooth") is not True or \
                exact_clickable_enabled(root,"Найти Bluetooth-адаптер") is not False:
            raise RuntimeError("Only permission request may be actionable before Bluetooth permission")
        tap("Главная")
        wait_for("Подключение", "База ошибок")
        tap("Подключение")
        wait_for("Подключение", "Разрешить Bluetooth")
        reveal("Выбрать машину", exact=True)
        completed.append(save(output, "10b-home-connection", "Выбрать машину", enabled_actions=("Выбрать машину",)))
        tap("Выбрать машину")
        if args.master_review:
            completed.extend(capture_master_navigation(output))
        else:
            completed.extend(capture_driver(output,"11",check_back=True))
        # Narrow display and larger accessibility font. No attempt to claim
        # physical-phone or all-navigation-mode coverage from this emulator.
        adb("shell", "wm", "size", "960x1920")
        adb("shell", "settings", "put", "system", "font_scale", "1.4")
        launch()
        compact_label="Bluetooth · нужно разрешение"
        completed.append(save(output, "12-home-narrow-large-font", "Подключение",
                              compact_label, "Главная", "Диагностика", "История", "Настройки",
                              forbidden=("Блок машины","Нет разрешения Bluetooth")))
        root,_=hierarchy()
        action=narrow_tile_action(root,"Подключение")
        if not action or action[0]!="ready":
            raise RuntimeError("Home connection action must be fully visible without a swipe at 320 dp / 1.4")
        tap(compact_label)
        completed.append(save(output,"12a-narrow-connection-details","Состояние соединения","К подключению","Закрыть"))
        back()
        wait_for(compact_label,"Подключение")
        reveal_narrow_tile("База ошибок")
        completed.append(save(output, "12b-narrow-fault-tile", "База ошибок"))
        reveal_narrow_tile("Справочники")
        completed.append(save(output, "12c-narrow-reference-tile", "Справочники"))
        # UIAutomator exposes semantic text even when visually clipped. These
        # labels are additionally checked by human review of the saved PNG.
        tap("История")
        reveal("Записи параметров",exact=True)
        completed.append(save(output, "13-history-narrow-large-font", "Записи параметров",
                              enabled_actions=("Записи параметров",)))
        tap("Главная")
        wait_for("Подключение")
        tap("Диагностика")
        if args.master_review:
            completed.append(capture_modes(output,"14-master-modes",master=True))
        else:
            completed.extend(capture_driver(output,"14",check_back=False))
        completed.extend(capture_scan_preview(output, "15-scan-demo-narrow"))
        adb("shell", "wm", "size", "1080x2340")
        adb("shell", "settings", "put", "system", "font_scale", "1.0")
        completed.extend(capture_scan_preview(output, "16-scan-demo", check_filters=True))
        completed.extend(capture_equipment_preview(output))
        completed.extend(capture_saved_preview(output))
        (output / "result.json").write_text(json.dumps({
            "status": "passed", "screens": completed, "apiLevel": sdk,
            "scope": "Android 35 emulator; offline UI only; visual approval required"
        }, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception:
        # Keep the actual failing viewport and logcat, not just error text.
        try:
            (output / "failure.png").write_bytes(adb("exec-out", "screencap", "-p"))
            _, raw = hierarchy()
            (output / "failure.xml").write_bytes(raw)
        except Exception:
            pass
        try:
            (output / "failure-logcat.txt").write_bytes(adb("logcat", "-d", "-t", "500"))
        except Exception:
            pass
        raise
    finally:
        adb("shell", "am", "force-stop", PACKAGE)
        adb("shell", "wm", "size", "reset")
        adb("shell", "wm", "density", "reset")
        adb("shell", "settings", "put", "system", "font_scale", "1.0")

if __name__ == "__main__":
    main()
