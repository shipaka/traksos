"""Reject simulated readings or a switch to an offline UI fixture in a driver APK."""
import argparse
import re
import zipfile
from pathlib import Path


# Legacy recording origin identifiers remain necessary to exclude old sample CSVs.
# Match UI labels and actual simulator entry points, not those storage identifiers.
FORBIDDEN = (
    "mini_ui_scan_preview", "mini_ui_equipment", "mini_demo_history",
    "0.2-demo", "-ui-fixture", "DEMO-ABS-01", "DEMO-EBS-01", "Демо-код ",
    "ДЕМО · без подключения", "Вставить синтетический пример",
    "Демонстрационные данные", "Учебная запись · данные вымышлены",
    "Графики ниже работают в деморежиме", "Записать демо", "Демо графиков",
    "Демо · запись", "Начать демо-диагностику", "История и демо прицепов",
    "Совпал префикс демо", "Такое поле есть и в демо", "Демо · нет связи",
    "ДЕМО: данные поступают", "Демонстрационный выбор",
    "Только учебные данные", "Включите демо", "Демонстрационная запись",
    "Активная · ДЕМО", "ЭБУ: нет связи · ДЕМО", "Демо-адаптер отключён",
    "Демо · без связи", "Пример учебный.", "ДЕМО · поиск блока",
)
TEST_CLASSES = ("SimulatedAdapter", "DemoSession", "DemoElectricalPreview",
                "MiniParameterDemo", "DemoReport", "DemoReports", "DemoReportCodec")


def check(path):
    markers = FORBIDDEN + tuple("Lru/traksos/minidiagnostic/" + name + ";" for name in TEST_CLASSES)
    with zipfile.ZipFile(path) as apk:
        dex = [name for name in apk.namelist() if re.fullmatch(r"classes[0-9]*\.dex", name)]
        if not dex:
            raise ValueError("Missing compiled app code")
        failed = set()
        for name in dex:
            data = apk.read(name)
            failed.update(label for label in markers if label.encode() in data)
        manifest = apk.read("AndroidManifest.xml")
        for label in ("0.2-demo", "-ui-fixture"):
            if label.encode() in manifest or label.encode("utf-16le") in manifest:
                failed.add(label)
        if failed:
            raise ValueError("Unexpected driver APK content: " + ", ".join(sorted(failed)))
        print(f"Driver app check passed ({len(dex)} DEX files)")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    check(parser.parse_args().apk)
