import json
import unittest

from compare_autocom_transports import compare, HEADER, FOOTER

def usb(*chunks):
    return [json.dumps({"direction": d, "time_s": str(i), "packet": i,
                        "hex": data.hex()})
            for i, (d, data) in enumerate(chunks, 1)]

def report(*chunks):
    body = [" ".join((str(i*100), d, data.hex(" ")))
            for i, (d, data) in enumerate(chunks)]
    return "\n".join([HEADER, *body, FOOTER])

def sample(serial=b"*1 12345678\r", firmware=b"*1622\r"):
    return [("TX", b"*20A\r"), ("RX", b"*CDP+\r"),
            ("TX", b"*200\r"), ("RX", serial),
            ("TX", b"*201\r"), ("RX", firmware)]

class AutocomTransportCompareTest(unittest.TestCase):
    def test_matching_observations_do_not_prove_compatibility(self):
        chunks = sample()
        r = compare(usb(*chunks), report(*chunks))
        self.assertEqual("MATCHING_OBSERVATIONS", r["outcome"])
        self.assertFalse(r["authenticated"])
        self.assertFalse(r["transport_equivalence_proven"])
        self.assertFalse(r["ecu_read_verified"])
        self.assertNotIn("12345678", json.dumps(r))

    def test_serial_and_format_conflicts(self):
        for changed in (sample(serial=b"*1 98765432\r"),
                        sample(serial=b"*12345678\r")):
            r = compare(usb(*sample()), report(*changed))
            self.assertEqual("CONFLICT", r["outcome"])
            self.assertEqual("CONFLICT", r["fields"]["SERIAL"])

    def test_fragmentation_missing_and_unknown_runs(self):
        chunks = sample()
        split = chunks[:1] + [("RX", b"*CD"), ("RX", b"P+\r")] + chunks[2:]
        self.assertEqual("MATCHING_OBSERVATIONS",
                         compare(usb(*chunks), report(*split))["outcome"])
        self.assertEqual("INCOMPLETE",
                         compare(usb(*chunks), report(*chunks[:-1]))["outcome"])
        unknown = chunks + [("TX", b"*unknown\r"), ("RX", b"\x00\xff")]
        self.assertEqual("INCOMPLETE",
                         compare(usb(*unknown), report(*chunks))["outcome"])

    def test_voltage_may_differ_and_is_not_identity(self):
        chunks = sample() + [("TX", b"*203\r"), ("RX", b"*0 2400\r")]
        changed = sample() + [("TX", b"*203\r"), ("RX", b"*1 2500\r")]
        r = compare(usb(*chunks), report(*changed))
        self.assertEqual("MATCHING_OBSERVATIONS", r["outcome"])
        self.assertFalse(r["voltage_compared"])

    def test_reject_ambiguous_truncated_or_invalid_report(self):
        good = report(*sample())
        for bad in (good+"\n"+good, good.replace(FOOTER, ""),
                    good.replace(FOOTER, "Запись ограничена:\n"+FOOTER),
                    good.replace("100 RX", "999999 RX")):
            with self.assertRaises(ValueError):
                compare(usb(*sample()), bad)

if __name__ == "__main__":
    unittest.main()
