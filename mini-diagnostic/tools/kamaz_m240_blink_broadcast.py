"""M240 blink-code component index and periodic broadcast inventory.
Sources: AEC 07.05.119 pp.18-19 and ABIT.24004.000.TO3 (2012) pp.3-15.
The former is a manual lookup, not optical pulse decoding. The latter is a
documented expectation, not detection of a fault or proof of ECU identity.
"""
from kamaz_abit_m240_reference import PROFILE, SOURCE

PROTOCOL_SOURCE = "https://abit.spb.ru/files/m240_J1939.pdf"
BLINK = {
    "112": "ДПКВ", "113": "ДПРВ", "114": "Фазовое положение ДПРВ",
    "131": "Питание датчиков", "133": "Датчик давления рампы",
    "211": "Датчик воды в топливе", "215": "Температура топлива",
    "221": "Педаль газа", "226": "Превышение оборотов",
    "231": "Давление впускного коллектора", "232": "Атмосферное давление",
    "233": "Температура воздуха наддува", "234": "Температура впускного коллектора",
    "241": "Датчик температуры ОЖ", "242": "Перегрев двигателя",
    "243": "Датчик давления масла", "244": "Датчик температуры масла",
    "245": "Перегрев масла", "253": "Давление рампы", "324": "Датчик скорости",
}
for cylinder, code in enumerate(("141","142","143","144","145","146","147","148","149","151","152","153"),1):
    BLINK[code] = f"Электрическая цепь форсунки цилиндра {cylinder}"

# PGN: (documented period range in milliseconds or None for on-request,
#       SPNs selected from the transmitted-message list)
BROADCAST = {
    61444: ((25,50),(899,512,513,190,1483,1675)),
    61443: ((50,50),(558,91,559,92)),
    65247: ((250,250),(514,)),
    65265: ((100,100),(70,84,595,596,597,598,599,600,601,602,86)),
    65261: (None,(74,87,88)),
    65262: ((1000,1000),(110,174,175)),
    65188: ((1000,1000),(1136,)),
    65269: ((1000,1000),(108,)),
    65276: ((1000,1000),(96,)),
    65270: ((500,500),(102,105,106,173)),
    65263: ((500,500),(94,98,100,109,111)),
    65243: ((500,500),(156,)),
    65213: ((1000,1000),(975,977,1639)),
    65266: ((100,100),(183,184,51)),
    65271: ((1000,1000),(168,158)),
    65253: (None,(247,249)),
    65251: ((5000,5000),(188,539,528,540,529,541,530,542,531,543,532,544,533)),
    65249: ((5000,5000),(901,902,557,546,551,548,552,549,553,550,554,547,556,555)),
    61440: ((100,100),(900,520,1715,1717)),
    65242: (None,(965,234)),
    65226: ((1000,1000),(987,624,623,1213)),
    65227: (None,(987,624,623,1213)),
}

def lookup_blink(code, *, profile):
    if profile != PROFILE:
        return {"status":"profile_not_bound"}
    if not isinstance(code,str) or len(code)!=3 or not code.isascii() or not code.isdigit():
        return {"status":"invalid_code"}
    component = BLINK.get(code)
    return dict(code=code,component=component,source=SOURCE,source_pages=[18,19],
                status="documented_component" if component else "unknown",
                exact_dtc=None,vehicle_validated=False,
                guidance="Уточнить SPN/FMI и сопутствующие ошибки. Блинк-код не определяет характер электрического дефекта.")


def broadcast_reference(pgn, spn, *, profile, source_bound):
    if profile != PROFILE or source_bound is not True:
        return None
    entry = BROADCAST.get(pgn)
    if entry is None or spn not in entry[1]:
        return None
    period = entry[0]
    return dict(source=PROTOCOL_SOURCE,document="ABIT.24004.000.TO3 (2012)",
                pgn=pgn,spn=spn,period_ms=list(period) if period else None,
                mode="periodic" if period else "on_request",
                vehicle_validated=False)
