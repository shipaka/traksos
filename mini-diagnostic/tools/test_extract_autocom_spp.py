import io
import json
import unittest

from extract_autocom_spp import extract

HOST = "02:00:00:00:00:01"
VCI = "02:00:00:00:00:02"

def row(number=11, time="0.1", direction="TX", payload=b"*20A\r", wire_payload=None, **changes):
    src, dst = (HOST, VCI) if direction == "TX" else (VCI, HOST)
    values = dict(num=str(number), time=time, cap="100", length="100",
                  handle="0x0042", start="10", src=src, dst=dst, dlci="6",
                  declared=str(len(payload)), payload=payload.hex())
    if wire_payload is not None:
        values["payload"] = wire_payload
    values.update(changes)
    return "\t".join(values.values()) + "\n"

def review(rows):
    out = io.StringIO()
    result = extract(rows, out, HOST, VCI, 0x42, 10, 6)
    return result, [json.loads(line) for line in out.getvalue().splitlines()]

class AutocomSppExtractTest(unittest.TestCase):
    def test_fragmented_and_coalesced_bidirectional_frames(self):
        result, frames = review([row(payload=b"*20"),
            row(12,"0.2",payload=b"A\r"),
            row(13,"0.3","RX",b"*CD"),row(14,"0.4","RX",b"P+\r*0\r")])
        self.assertEqual([(x["direction"],x["ascii"]) for x in frames],
                         [("TX","*20A"),("RX","*CDP+"),("RX","*0")])
        self.assertEqual(frames[0]["start_s"],"0.1")
        self.assertEqual(frames[0]["end_s"],"0.2")
        self.assertEqual(result["counts"]["RX_frames"],2)
        self.assertFalse(result["ecu_read_verified"])

    def test_interleaving_does_not_combine_directions(self):
        _, frames = review([row(payload=b"*20"),row(12,"0.2","RX",b"*CDP+\r"),
                            row(13,"0.3",payload=b"A\r")])
        self.assertEqual([(x["direction"],x["ascii"]) for x in frames],
                         [("RX","*CDP+"),("TX","*20A")])

    def test_private_summary_never_contains_identifiers(self):
        result, frames = review([row(direction="RX",payload=b"*PRIVATE123\r")])
        self.assertEqual(frames[0]["ascii"],"*PRIVATE123")
        serialized = json.dumps(result)
        for private in (HOST,VCI,"PRIVATE123"):
            self.assertNotIn(private,serialized)
        self.assertFalse(result["complete_session_proven"])
        self.assertFalse(result["vehicle_io"])

    def test_binary_and_unfinished_recording(self):
        result, frames = review([row(payload=b"\x00\xff\r*20")])
        self.assertEqual(frames,[])
        self.assertEqual(result["counts"]["TX_non_ascii_or_control_bytes"],2)
        self.assertEqual(result["counts"]["TX_unfinished_at_capture_end"],1)

    def test_session_and_direction_guards(self):
        for changes in ({"handle":"0x0043"},{"start":"9"},{"start":""},
                        {"dlci":"7"},{"src":VCI},{"dst":"02:00:00:00:00:03"},
                        {"dlci":"6,6"}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                review([row(**changes)])

    def test_length_truncation_and_ambiguous_payload(self):
        for changes in ({"cap":"99"},{"declared":"6"},{"wire_payload":"2a,30"},
                        {"wire_payload":"2:a0"},{"wire_payload":""}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                review([row(**changes)])

    def test_order_and_empty(self):
        for rows in ([],[row(10)],[row(12),row(11)],[row(11,"0.2"),row(12,"0.1")]):
            with self.assertRaises(ValueError):
                review(rows)

if __name__ == "__main__":
    unittest.main()
