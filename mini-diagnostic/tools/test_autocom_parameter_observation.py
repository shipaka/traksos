import unittest
from autocom_parameter_observation import parse_parameter_reply
from autocom_command_census import tx_family, rx_family

class ParameterObservationTest(unittest.TestCase):
    def test_numeric_encoding_needs_evidence(self):
        self.assertEqual(parse_parameter_reply(b"*97 116 10 255\r",116).status,
                         "ENCODING_UNESTABLISHED")
        p = parse_parameter_reply(b"*97 116 10 255\r",116,10,10)
        self.assertEqual(p.status,"OBSERVED_UNVERIFIED_PAYLOAD")
        self.assertEqual(p.payload,b"\x0a\xff")

    def test_hex_and_mixed_profiles(self):
        self.assertEqual(parse_parameter_reply(b"*97 74 0A FF\r",116,16,16).payload,b"\x0a\xff")
        self.assertEqual(parse_parameter_reply(b"*97 74 10 255\r",116,16,10).payload,b"\x0a\xff")
        self.assertEqual(parse_parameter_reply(b"*97 74 10\r",116,10,10).status,"INDEX_MISMATCH")

    def test_not_a_dtc_count(self):
        for frame in (b"*88 0\r",b"*255\r",b"*80 0\r"):
            self.assertEqual(parse_parameter_reply(frame,1,10,10).status,"UNEXPECTED_PREFIX")

    def test_reject_incomplete_and_coalesced(self):
        for frame in (b"*97 1 1", b"*97 1 1\r*97 1 1\r"):
            self.assertEqual(parse_parameter_reply(frame,1,10,10).status,"INCOMPLETE_OR_MULTIPLE")

    def test_reject_bad_bytes(self):
        for frame in (b"*97 1 256\r",b"*97 1 -1\r",b"*97 1 1  2\r",b"*97 1\r"):
            self.assertEqual(parse_parameter_reply(frame,1,10,10).status,"INVALID_FIELDS")
        self.assertEqual(parse_parameter_reply(b"*97 1 \xff\r",1,10,10).status,"INVALID_FRAME")

    def test_family_classification_only(self):
        self.assertEqual(tx_family("*607"),"SESSION_CLOSE_CANDIDATE")
        self.assertEqual(tx_family("*607_1"),"UNKNOWN_TX")
        self.assertEqual(tx_family("*608_21_74"),"PARAMETER_QUERY_CANDIDATE")
        self.assertEqual(tx_family("*608_18_example"),"DTC_QUERY_UNVERIFIED")
        self.assertEqual(rx_family("*Wireless com enabled"),"WIRELESS_ENABLED_MESSAGE")

if __name__ == "__main__":
    unittest.main()
