"""Generate a draft navigation index; never export fault definitions."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
REL = "mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/KnorrTebs4Reference.kt"
SRC = HERE.parents[2] / REL
NODES = {
 "ecu-config": ("ЭБУ", "Конфигурация", "Установка TEBS", "Тягач и прицеп", "Контроль сигналов", "ТО"),
 "power": ("Питание", "Питание датчиков", "Масса электроники"),
 "wheel-sensors": ("Датчик колеса SAL", "Датчик колеса SAR", "Датчик колеса SL", "Датчик колеса SR", "Датчики колёс", "Контроль износа"),
 "brake-control": ("ABS", "EBS", "Клапан ABS (4S/3M)", "Датчик поперечного ускорения"),
 "air-pressure": ("Управляющая пневмолиния", "Управляющее давление", "Измерение давления", "Давление питания", "Датчик управляющего давления",
                  "Датчик давления питания", "Левый тормоз", "Правый тормоз", "Датчик давления левого тормоза", "Датчик давления правого тормоза"),
 "suspension": ("Подъёмные оси", "LSF", "Давление подвески"),
 "aux-adl": ("Масса AUX", "ADL", "AUX 1", "AUX 2", "AUX 3", "AUX 4", "AUX 5"),
}
PAGE_REVIEW = {14, 15, 16, 22, 23, 24, *range(45, 53)}
CAUSE_REVIEW = {147, 149, 152}
EXCLUDED = {9, 11, *range(41, 45), 58, 95, 96, 100, 107, 109, 111, *range(141, 145),
            150, 171, 130, 148, *range(153, 157), 165, 166}

def project(text):
    src = re.findall(r'^\s*"([1-9][0-9]*)" to \("([^"]+)" to ', text, re.M)
    if len(src) != len({code for code, _ in src}):
        raise ValueError("Duplicate literal display keys")
    label_map = {label: node for node, labels in NODES.items() for label in labels}
    if set(label_map) != {label for _, label in src}:
        raise ValueError("Unknown, missing or renamed node in reference")
    groups = defaultdict(lambda: defaultdict(list))
    for code, label in sorted(src, key=lambda x: int(x[0])):
        if int(code) in EXCLUDED:
            raise ValueError("Previously excluded code entered the archive")
        groups[label_map[label]][label].append(code)
    return {
        "publication": "blocked",
        "scope": {"family":"Knorr TEBS4","channel":"ECUtalk 3.3 display decimal","rawDtc":False,"applicability":"unconfirmed"},
        "archive": REL,
        "groups": [{"system":system,"nodes":[{"label":name,"keys":keys} for name,keys in sorted(groups[system].items())]}
                   for system in NODES],
        "editorialReview": {
            "examplesRequiringOriginalPage": sorted(PAGE_REVIEW),
            "causesNotEstablished": sorted(CAUSE_REVIEW),
            "alreadyExcludedExamples": sorted(EXCLUDED),
        },
    }

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    rendered = json.dumps(project(SRC.read_text()), ensure_ascii=False, indent=2) + "\n"
    if args.check:
        if (HERE / "index.json").read_text() != rendered:
            raise SystemExit("Index does not match local reference")
    else:
        (HERE / "index.json").write_text(rendered)

if __name__ == "__main__":
    main()
