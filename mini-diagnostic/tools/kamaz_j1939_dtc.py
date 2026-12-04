"""Passive J1939 DTC reference interpretation (no vehicle commands).

Sources: SAE J1939-73; https://www.csselectronics.com/pages/j1939-73-dm1-diagnostic-message-dtc
https://opus-update.topcon.com/projektor/2021_4_3/online_manual/dm1_dm2.html
Descriptions are standard FMI categories, not OEM-specific confirmed diagnoses.
"""
from kamaz_parameter_guidance import GUIDANCE
from kamaz_j1939_extended_signals import EXTRA_SIGNALS

FMI = {
    0: ("Физический параметр выше нормы, высокая степень", "physical_high", "Сравнить с независимым измерением и нормой конкретного двигателя."),
    1: ("Физический параметр ниже нормы, высокая степень", "physical_low", "Подтвердить измерением и проверить соответствующую систему."),
    2: ("Нестабильные или неправдоподобные данные", "signal", "Записать график, проверить питание, разъёмы и перемежающийся дефект."),
    3: ("Напряжение выше нормы или замыкание на высокий потенциал", "electrical", "По схеме проверить опорное питание, массу и сигнальный провод на замыкание."),
    4: ("Напряжение ниже нормы или замыкание на низкий потенциал", "electrical", "По схеме проверить питание, сигнальный провод и возможное замыкание на массу."),
    5: ("Ток ниже нормы или обрыв цепи", "electrical", "Проверить разъём, целостность цепи и сопротивление отключённого элемента по документации."),
    6: ("Ток выше нормы или замыкание цепи на массу", "electrical", "При отключённом питании проверить проводку и нагрузку по заводской схеме."),
    7: ("Механическая система не отвечает должным образом", "mechanical", "Проверить механическое состояние, препятствия движению и обратную связь без принудительной активации."),
    8: ("Некорректная частота, длительность импульса или период", "signal", "Проверить форму сигнала осциллографом и условия измерения."),
    9: ("Нарушена частота обновления сообщения", "network", "Проверить питание передающего блока, сеть и наличие ожидаемых сообщений."),
    10: ("Недопустимая скорость изменения параметра", "signal", "Записать переходный процесс и сопоставить с независимым измерением."),
    11: ("Причина неисправности не определена", "unknown", "Нужна заводская процедура для конкретного кода."),
    12: ("Неисправность интеллектуального компонента", "component", "Проверить питание, массу, связь и идентификацию прежде чем заменять блок."),
    13: ("Нарушена калибровка", "calibration", "Сверить версию и предусмотренную изготовителем процедуру; автоматически не калибровать."),
    14: ("Специальные инструкции изготовителя", "oem", "Найти руководство по точному ECU и DTC."),
    15: ("Параметр выше нормы, низкая степень", "physical_high", "Сверить показание с нормой в текущем режиме."),
    16: ("Параметр выше нормы, средняя степень", "physical_high", "Подтвердить значение и оценить условия нагрузки."),
    17: ("Параметр ниже нормы, низкая степень", "physical_low", "Сверить показание с нормой в текущем режиме."),
    18: ("Параметр ниже нормы, средняя степень", "physical_low", "Подтвердить значение независимым измерением."),
    19: ("Ошибочные данные получены по сети", "network", "Установить передающий ECU; проверить его DTC, питание и передаваемые данные."),
    20: ("Дрейф данных в сторону увеличения", "signal", "Сравнить показание с эталоном при известных условиях."),
    21: ("Дрейф данных в сторону уменьшения", "signal", "Сравнить показание с эталоном при известных условиях."),
    31: ("Условие неисправности присутствует", "oem", "Уточнить смысл SPN/FMI по документации изготовителя."),
}
# General component names; proprietary SPNs remain unidentified.
COMPONENTS = {
    84: "Скорость автомобиля", 91: "Педаль акселератора",
    92: "Нагрузка двигателя", 94: "Давление подачи топлива",
    96: "Уровень топлива", 98: "Уровень масла",
    100: "Давление масла", 102: "Давление наддува",
    105: "Температура впускного коллектора", 108: "Атмосферное давление",
    109: "Давление охлаждающей жидкости", 110: "Температура ОЖ",
    111: "Уровень ОЖ", 156: "Давление рампы управления моментом впрыска 1",
    157: "Давление дозирующей рампы 1", 164: "Управляющее давление впрыска",
    167: "Потенциал системы зарядки", 168: "Питание ECU",
    171: "Температура окружающего воздуха", 174: "Температура топлива",
    175: "Температура масла", 182: "Расход топлива за поездку",
    183: "Расход топлива", 184: "Топливная экономичность",
    190: "Обороты двигателя", 235: "Моточасы ХХ", 236: "Топливо на ХХ",
    245: "Пробег", 247: "Моточасы", 250: "Расход топлива суммарный",
    512: "Запрошенный момент", 513: "Фактический момент",
    514: "Расчётный момент трения", 515: "Заданные обороты",
    523: "Текущая передача", 524: "Выбранная передача",
    1349: "Давление дозирующей рампы 2",
}

COMPONENTS.update({row[1]: row[2] for row in EXTRA_SIGNALS})


def describe_dtc(dtc):
    fmi = dtc["fmi"]
    spn = dtc["spn"]
    meaning, category, check = FMI.get(fmi, (
        "Зарезервированный или нераспознанный FMI", "unknown",
        "Проверить версию стандарта и документацию ECU."))
    component = COMPONENTS.get(spn)
    result = dict(dtc, component=component, fmi_description=meaning,
                  category=category, checks=[check], evidence="generic_reference",
                  oem_confirmed=False)
    if spn is None:
        result["checks"].append("Старый способ кодирования SPN: нужна документация ECU.")
    elif component is None:
        result["checks"].append("SPN отсутствует в справочнике. Сохранить сырой код и идентификатор ECU.")
    elif category in ("physical_high", "physical_low") and spn in GUIDANCE:
        _, physical_check, safety = GUIDANCE[spn]
        result["checks"].append(physical_check)
        result["safety"] = safety
    if spn in (100, 110, 111, 175):
        result["safety"] = "При аварийном предупреждении безопасно остановить автомобиль, заглушить двигатель и следовать руководству; горячую систему не открывать."
    if spn in (94, 156, 157, 164, 1349):
        result["safety"] = "Не разъединять топливную систему под давлением; действовать по процедуре изготовителя."
    return result


def decode_dtc(raw):
    if len(raw) != 4:
        raise ValueError("DTC requires four bytes")
    cm = raw[3] >> 7
    return dict(raw=raw.hex(), cm=cm,
                spn=(raw[0] | raw[1] << 8 | (raw[2] & 0xE0) << 11) if cm == 0 else None,
                fmi=raw[2] & 31,
                occurrence_count=(raw[3] & 127) if (raw[3] & 127) != 127 else None)


def decode_lamps(raw):
    if len(raw) != 2:
        raise ValueError("two lamp bytes required")
    status = ("off", "on", "reserved", "unavailable")
    flash = ("slow", "fast", "reserved", "not_flashing_or_unavailable")
    return {name: {"status": status[(raw[0] >> shift) & 3],
                   "flash": flash[(raw[1] >> shift) & 3]}
            for name, shift in (("mil", 6), ("red_stop", 4),
                                ("amber_warning", 2), ("protect", 0))}


def decode_dm_payload(pgn, payload, *, single_frame=False):
    if pgn not in (65226, 65227):
        raise ValueError("not DM1/DM2")
    if single_frame:
        if len(payload) != 8 or payload[6:] != b"\xff\xff":
            raise ValueError("invalid single-frame diagnostic padding")
        payload = payload[:6]
    if len(payload) < 6 or (len(payload) - 2) % 4:
        raise ValueError("invalid diagnostic payload length")
    entries = [payload[i:i+4] for i in range(2, len(payload), 4)]
    empty = len(entries) == 1 and entries[0] == bytes(4)
    if not empty and any(x in (bytes(4), b"\xff"*4) for x in entries):
        raise ValueError("empty or unavailable DTC embedded in payload")
    faults = [] if empty else [describe_dtc(decode_dtc(raw)) for raw in entries]
    return {"diagnostic_message": "DM1" if pgn == 65226 else "DM2",
            "lamp_bytes": payload[:2].hex(), "lamps": decode_lamps(payload[:2]),
            "faults": faults, "complete": True,
            "state": "no_codes_reported" if empty else "codes_reported",
            "warning": "Сообщение относится к одному источнику и моменту записи; отсутствие кодов не подтверждает исправность."}
