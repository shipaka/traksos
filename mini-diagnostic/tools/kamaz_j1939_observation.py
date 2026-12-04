"""Offline J1939 baseline for KAMAZ research. No bus writes or adapter control.
References: SAE J1939-71 / Digital Annex; https://dbcutility.com/blog/common-j1939-pgns-spns/
https://canboat.github.io/canboat/canboat-j1939.html
Signal metadata is a reference candidate, not vehicle validation or service limits.
Input JSONL: {"can_id":"18FEEE00","data":"78FFFFFFFFFFFFFF","extended":true}
CAN ID string is hexadecimal; integer is numeric. Classical CAN, 8-byte frames.
"""
from dataclasses import dataclass
import argparse
import json
from pathlib import Path
from kamaz_parameter_guidance import interpret, profile_signal_note, PROFILES
from kamaz_j1939_dtc import decode_dm_payload
from kamaz_j1939_bam import BamAssembler
from kamaz_j1939_extended_signals import EXTRA_SIGNALS, wheel_speeds
from kamaz_abit_m240_reference import PROFILE as M240_DTC_PROFILE, lookup as lookup_m240
from kamaz_m240_blink_broadcast import broadcast_reference


@dataclass(frozen=True)
class Signal:
    pgn: int
    spn: int
    name: str
    byte: int  # one-based
    length: int
    scale: float
    offset: float
    unit: str


SIGNALS = (
    Signal(61444, 190, "Обороты двигателя", 4, 2, .125, 0, "об/мин"),
    Signal(61444, 513, "Фактический момент двигателя", 3, 1, 1, -125, "%"),
    Signal(61444, 512, "Запрос момента водителем", 2, 1, 1, -125, "%"),
    Signal(61443, 91, "Педаль акселератора", 2, 1, .4, 0, "%"),
    Signal(61443, 92, "Нагрузка двигателя при текущих оборотах", 3, 1, 1, 0, "%"),
    Signal(65262, 110, "Температура ОЖ", 1, 1, 1, -40, "°C"),
    Signal(65262, 174, "Температура топлива", 2, 1, 1, -40, "°C"),
    Signal(65262, 175, "Температура масла двигателя", 3, 2, .03125, -273, "°C"),
    Signal(65263, 94, "Давление подачи топлива", 1, 1, 4, 0, "кПа"),
    Signal(65263, 98, "Уровень масла двигателя", 3, 1, .4, 0, "%"),
    Signal(65263, 100, "Давление масла двигателя", 4, 1, 4, 0, "кПа"),
    Signal(65263, 109, "Давление ОЖ", 7, 1, 2, 0, "кПа"),
    Signal(65263, 111, "Уровень ОЖ", 8, 1, .4, 0, "%"),
    Signal(65265, 84, "Скорость по колёсам", 2, 2, 1/256, 0, "км/ч"),
    Signal(65248, 245, "Общий пробег", 5, 4, .125, 0, "км"),
    Signal(65266, 183, "Расход топлива", 1, 2, .05, 0, "л/ч"),
    Signal(65266, 184, "Мгновенная топливная экономичность", 3, 2, 1/512, 0, "км/л"),
    Signal(65257, 250, "Общий расход топлива", 5, 4, .5, 0, "л"),
    Signal(65276, 96, "Уровень топлива", 2, 1, .4, 0, "%"),
    Signal(65271, 168, "Напряжение питания ЭБУ", 5, 2, .05, 0, "В"),
    Signal(65269, 108, "Атмосферное давление", 1, 1, .5, 0, "кПа"),
    Signal(65269, 171, "Температура окружающего воздуха", 4, 2, .03125, -273, "°C"),
    Signal(65253, 247, "Моточасы двигателя", 1, 4, .05, 0, "ч"),
    Signal(65270, 102, "Давление наддува (избыточное)", 2, 1, 2, 0, "кПа"),
    Signal(65270, 105, "Температура впускного коллектора", 3, 1, 1, -40, "°C"),
    Signal(65243, 157, "Давление дозирующей топливной рампы 1", 3, 2, 0.00390625, 0, "МПа"),
    Signal(65243, 156, "Давление рампы управления моментом впрыска 1", 5, 2, 0.00390625, 0, "МПа"),
    Signal(65243, 164, "Управляющее давление впрыска", 1, 2, 0.00390625, 0, "МПа"),
    Signal(65243, 1349, "Давление дозирующей рампы 2", 7, 2, 0.00390625, 0, "МПа"),
    Signal(65247, 515, "Заданные обороты двигателя", 2, 2, 0.125, 0, "об/мин"),
    Signal(65247, 514, "Номинальный момент трения", 1, 1, 1, -125, "%"),
    Signal(61445, 524, "Выбранная передача", 1, 1, 1, -125, "передача"),
    Signal(61445, 523, "Фактическая передача", 4, 1, 1, -125, "передача"),
    Signal(65271, 167, "Напряжение системы зарядки", 3, 2, 0.05, 0, "В"),
    Signal(65244, 235, "Моточасы на холостом ходу", 5, 4, 0.05, 0, "ч"),
    Signal(65244, 236, "Расход топлива на холостом ходу суммарный", 1, 4, 0.5, 0, "л"),
    Signal(65257, 182, "Расход топлива за поездку", 1, 4, 0.5, 0, "л"),
) + tuple(Signal(*row) for row in EXTRA_SIGNALS)
BY_PGN = {}
for signal in SIGNALS:
    BY_PGN.setdefault(signal.pgn, []).append(signal)


def parse_id(can_id):
    if type(can_id) is not int or not 0 <= can_id <= 0x1FFFFFFF:
        raise ValueError("invalid 29-bit CAN ID")
    # Reserved/extended data page is outside this baseline.
    if can_id & 0x02000000:
        raise ValueError("unsupported extended data page")
    pf = (can_id >> 16) & 255
    pgn = (can_id >> 8) & 0x3FFFF
    if pf < 240:
        pgn &= 0x3FF00
    return pgn, can_id & 255, ((can_id >> 8) & 255) if pf < 240 else None


def decode(can_id, data, *, extended):
    if extended is not True:
        raise ValueError("explicit extended CAN frame required")
    if not isinstance(data, bytes) or len(data) != 8:
        raise ValueError("exactly 8 data bytes required")
    pgn, source, destination = parse_id(can_id)
    values = []
    for s in BY_PGN.get(pgn, []):
        raw = int.from_bytes(data[s.byte-1:s.byte-1+s.length], "little")
        high = raw >> (8*(s.length-1))
        # Standard numeric coding: 0xFB..0xFD reserved, 0xFE error,
        # 0xFF unavailable. Avoid displaying reserved as a real value.
        status = "valid" if high <= 0xFA else {
            0xFE: "error", 0xFF: "unavailable"
        }.get(high, "reserved")
        item = dict(spn=s.spn, name=s.name, unit=s.unit, raw=raw,
                    status=status, value=raw*s.scale+s.offset if status=="valid" else None)
        # ETC2 gear 251 means Park, not numeric gear 126 or generic reserved.
        if s.spn in (523,524) and raw == 251:
            item.update(status="enumerated", value=None, label="P", meaning="park")
        values.append(item)
    result = dict(pgn=pgn, source=source, destination=destination,
                  raw=data.hex(), values=values, evidence="reference_only")
    if pgn == 65215:
        result["derived_wheel_speeds"] = wheel_speeds(values)
    if pgn in (65226, 65227):
        try:
            result.update(decode_dm_payload(pgn, data, single_frame=True))
            result["dtc"] = result["faults"][0] if result["faults"] else None
        except ValueError as exc:
            result.update(complete=False, state="invalid_diagnostic_payload",
                          error=str(exc), dtc=None)
    return result


def decode_record(record, *, profile=None, regime=None, ecu_profile=None,
                  expected_bus=None, expected_source=None):
    """Optional verified-by-operator document/measurement context.
    JSONL input cannot grant its own verification or override the CLI context.
    """

    identifier = record["can_id"]
    if isinstance(identifier, str):
        identifier = int(identifier, 16)
    result = decode(identifier, bytes.fromhex(record["data"]), extended=record.get("extended"))
    # A model/regime alone is insufficient on a multi-ECU capture.
    bound = (isinstance(expected_bus, str) and bool(expected_bus)
             and type(expected_source) is int and 0 <= expected_source <= 253
             and record.get("bus") == expected_bus and result["source"] == expected_source)
    for item in result["values"]:
        item["interpretation"] = interpret(
            item["spn"], item["value"], quality=item["status"],
            profile=profile, profile_verified=bound and profile is not None,
            regime=regime, regime_verified=bound and regime is not None)
        note = profile_signal_note(item["spn"], ecu_profile, bound and ecu_profile is not None)
        if note is not None:
            item["profile_note"] = note
    return result


def enrich_m240(result, *, bus, expected_bus, expected_source):
    """Bind documented lookup to an explicit capture channel and ECU address."""
    if (expected_bus is None or expected_source is None or
            bus != expected_bus or result.get("source") != expected_source):
        return result
    for item in result.get("values", []):
        reference = broadcast_reference(result["pgn"], item["spn"],
                                        profile=M240_DTC_PROFILE, source_bound=True)
        if reference is not None:
            item["m240_broadcast_reference"] = reference
    if result.get("complete") is not True:
        return result
    for fault in result.get("faults", []):
        if fault.get("cm") == 0:
            fault["oem_reference"] = lookup_m240(
                profile=M240_DTC_PROFILE, source_bound=True,
                spn=fault["spn"], fmi=fault["fmi"])
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("jsonl", type=Path)
    parser.add_argument("--verified-engine-profile", choices=sorted(PROFILES),
                        help="Explicit operator-confirmed document match; not automatic detection")
    parser.add_argument("--verified-regime", choices=("warm_low_idle", "warm_rated_speed",
                        "stable_operating", "running"),
                        help="Confirm actual conditions for every frame in this capture")
    parser.add_argument("--verified-ecu-profile", choices=("abit_m240",))
    parser.add_argument("--verified-engine-bus",
                        help="Explicit capture bus for the selected engine profile")
    parser.add_argument("--verified-engine-source", type=lambda x: int(x,0),
                        help="Explicit source address for the selected engine profile")
    parser.add_argument("--m240-aec-07-05-119-bus",
                        help="Operator-confirmed exact M240 reference revision and bus")
    parser.add_argument("--m240-aec-07-05-119-source", type=lambda x: int(x, 0),
                        help="Operator-confirmed source address on that bus")
    args = parser.parse_args()
    if ((args.m240_aec_07_05_119_bus is None) !=
            (args.m240_aec_07_05_119_source is None)):
        parser.error("M240 reference requires both bus and source")
    if args.m240_aec_07_05_119_source is not None and not 0 <= args.m240_aec_07_05_119_source <= 253:
        parser.error("invalid M240 source address")
    if bool(args.verified_engine_profile) != bool(args.verified_regime):
        parser.error("engine profile and measurement regime must be provided together")
    has_binding = args.verified_engine_bus is not None and args.verified_engine_source is not None
    if ((args.verified_engine_bus is None) != (args.verified_engine_source is None)):
        parser.error("engine binding requires both bus and source")
    if (args.verified_engine_profile or args.verified_ecu_profile) and not has_binding:
        parser.error("engine or ECU reference requires an explicit bus and source")
    if has_binding and not (args.verified_engine_bus and 0 <= args.verified_engine_source <= 253):
        parser.error("invalid engine binding")
    assembler = BamAssembler()
    with args.jsonl.open(encoding="utf-8") as handle:
        for index, line in enumerate(handle, 1):
            if not line.strip():
                continue
            record = None
            try:
                record = json.loads(line)
                result = decode_record(record, profile=args.verified_engine_profile,
                    regime=args.verified_regime, ecu_profile=args.verified_ecu_profile,
                    expected_bus=args.verified_engine_bus, expected_source=args.verified_engine_source)
            except (ValueError, KeyError, TypeError, AttributeError) as exc:
                result = {"error": str(exc)}
            if "error" not in result and isinstance(record, dict):
                enrich_m240(result, bus=record.get("bus"),
                    expected_bus=args.m240_aec_07_05_119_bus,
                    expected_source=args.m240_aec_07_05_119_source)
            print(json.dumps({"line": index, **result}, ensure_ascii=False))
            if "error" in result or not isinstance(record, dict):
                # An undecodable record can conceal dropped TP packets.
                for event in assembler.finish():
                    print(json.dumps({"line": index, **event}, ensure_ascii=False))
                continue
            if "bus" not in record or "timestamp" not in record:
                for event in assembler.finish():
                    print(json.dumps({"line": index, **event}, ensure_ascii=False))
                continue
            try:
                identifier = record["can_id"]
                if isinstance(identifier, str):
                    identifier = int(identifier, 16)
                events = assembler.feed(identifier, bytes.fromhex(record["data"]),
                    bus=record["bus"], timestamp=record["timestamp"],
                    extended=record.get("extended"))
            except (ValueError, KeyError, TypeError) as exc:
                events = assembler.finish() + [{"transport_state": "invalid_record",
                                                 "complete": False, "error": str(exc)}]
            for event in events:
                enrich_m240(event, bus=event.get("bus"),
                    expected_bus=args.m240_aec_07_05_119_bus,
                    expected_source=args.m240_aec_07_05_119_source)
                print(json.dumps({"line": index, **event}, ensure_ascii=False))
    for event in assembler.finish():
        print(json.dumps(event, ensure_ascii=False))


if __name__ == "__main__":
    main()
