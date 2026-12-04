"""M240 AEC 07.05.119 freeze-frame field reference, manual p.19.

https://abit.spb.ru/files/m240_code.pdf
Input is already extracted individual field bytes, NOT a raw DM4/UDS frame.
Manual lists field IDs, lengths and scaling, not framing, byte order or sentinel
rules. Require caller to explicitly declare byte order, and preserve uncertainty.
No vehicle commands.
"""
from kamaz_abit_m240_reference import PROFILE, SOURCE

# ID: (label, length, scale, offset, unit, applicable FF numbers)
FIELDS = {
    0x08: ("Режим работы двигателя",1,1,0,"код",(1,2,3,4)),
    0x09: ("Наддув",1,2,0,"кПа",(1,2,3,4)),
    0x0A: ("Обороты",2,.125,0,"об/мин",(1,2,3,4)),
    0x10: ("Нагрузка",1,1,0,"%",(1,2,3,4)),
    0x11: ("Температура ОЖ",1,1,-40,"°C",(1,2,3,4)),
    0x12: ("Скорость автомобиля",2,1/256,0,"км/ч",(1,2,3,4)),
    0x16: ("Давление рампы",2,1/256,0,"МПа",(1,2)),
    0x17: ("Педаль газа",1,.4,0,"%",(1,2)),
    0x18: ("Давление масла",1,4,0,"кПа",(1,)),
    0x19: ("Температура масла",2,1/32,-273,"°C",(1,)),
    0x1A: ("Давление топлива после фильтра",1,4,0,"кПа",(2,)),
    0x1B: ("Напряжение АКБ",2,.05,0,"В",(2,)),
}
# Original diagnostic hints, not OEM-specific service limits.
CHECKS = {
    0x08: "Уточнить значение режима по документации прошивки; числовой код сам по себе не диагноз.",
    0x09: "Сопоставить наддув с оборотами, нагрузкой и условиями события.",
    0x0A: "Определить, была ли ошибка при пуске, работе двигателя или остановке.",
    0x10: "Сопоставить нагрузку с оборотами и педалью.",
    0x11: "Сверить с температурой и условиями события; не открывать горячую систему охлаждения.",
    0x12: "Уточнить, была ли машина на стоянке или в движении.",
    0x16: "Сопоставить с заданным давлением, если есть запись того же события; не вскрывать рампу под давлением.",
    0x17: "Сопоставить положение педали с нагрузкой и оборотами.",
    0x18: "При низком давлении подтвердить манометром; при аварийном предупреждении заглушить двигатель.",
    0x19: "Сопоставить с температурой ОЖ и нагрузкой.",
    0x1A: "Проверить подачу и фильтр; не путать с давлением Common Rail.",
    0x1B: "Учитывать просадку при пуске, состояние питания и массы.",
}


def decode_freeze_fields(fields, *, profile, ff_type, byte_order, source_bound=False):
    if profile != PROFILE or source_bound is not True:
        raise ValueError("explicit exact M240 profile and source binding required")
    if type(ff_type) is not int or ff_type not in (1,2,3,4):
        raise ValueError("invalid freeze-frame type")
    if byte_order not in ("little","big"):
        raise ValueError("explicit byte order required")
    if not isinstance(fields,dict) or len(fields)>256:
        raise ValueError("expected bounded field mapping")
    expected = {key for key, row in FIELDS.items() if ff_type in row[-1]}
    results = []
    seen = set()
    for key, raw in fields.items():
        if type(key) is not int or not 0 <= key <= 255 or not isinstance(raw,bytes) or len(raw)>8:
            raise ValueError("invalid extracted field")
        seen.add(key)
        result = dict(id=f"{key:02X}",raw=raw.hex(),value=None)
        if key not in FIELDS:
            result["status"]="unknown_field"
        elif key not in expected:
            result["status"]="unexpected_for_frame_type"
        else:
            name,length,scale,offset,unit,_=FIELDS[key]
            result.update(name=name,unit=unit,check=CHECKS[key])
            if len(raw)!=length:
                result["status"]="invalid_length"
            else:
                number=int.from_bytes(raw,byte_order)
                result["raw_number"]=number
                # Conservative rejection of common reserved numeric encodings;
                # no assumption that the proprietary FF encoding is identical.
                if number >> (8*(length-1)) >= 0xFB:
                    result["status"]="possible_reserved_encoding"
                elif key==0x08 and not 1<=number<=8:
                    result["status"]="invalid_mode"
                else:
                    result["value"]=number*scale+offset
                    result["status"]="reference_candidate"
        results.append(result)
    return dict(profile=profile,source=SOURCE,source_page=19,ff_type=ff_type,
                kind="historical_freeze_frame",byte_order=byte_order,
                byte_order_verified=False,vehicle_validated=False,
                missing=[f"{key:02X}" for key in sorted(expected-seen)],
                fields=results,warning="Не текущие показания; порядок байтов и упаковка требуют подтверждения захватом.")
