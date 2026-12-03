import json
import unittest
from autocom_command_census import census, tx_family, rx_family

def row(direction, frame, packet=1, start="0.1", end="0.2"):
    return json.dumps({"direction":direction,"ascii":frame,"end_packet":packet,
                       "start_s":start,"end_s":end})

class CensusTest(unittest.TestCase):
    def test_exact_metadata(self):
        self.assertEqual(tx_family("*200"),"META_SERIAL")
        self.assertEqual(tx_family("*2000"),"UNKNOWN_TX")
        self.assertEqual(tx_family("*200_0"),"UNKNOWN_TX")
        self.assertEqual(tx_family("*20A"),"META_DEVICE")

    def test_families_never_imply_safe_commands(self):
        for frame, expected in [
            ("*60bc","HANDSHAKE_CANDIDATE"),
            ("*668_example","CAN_CONFIG_CANDIDATE"),
            ("*606B001_example","PERIODIC_CANDIDATE"),
            ("*608_example","ECU_EXCHANGE_CANDIDATE"),
            ("*609_example","SESSION_OR_FRAME_CANDIDATE"),
            ("*918A","SELF_TEST_UNVERIFIED"),
            ("*9999","UNKNOWN_TX")]:
            self.assertEqual(tx_family(frame),expected)

    def test_response_prefix_not_diagnostic_status(self):
        self.assertEqual(rx_family("*255"),"PREFIX_255")
        self.assertEqual(rx_family("*97 12 34"),"PREFIX_97")
        self.assertEqual(rx_family("*123456"),"UNSCOPED_NUMERIC")
        self.assertEqual(rx_family("*Wrong cable!"),"CABLE_MESSAGE")

    def test_count_only_and_privacy(self):
        raw = [row("TX","*200"),row("RX","*123456789",2),
               row("TX","*608_PRIVATE_TOKEN",3),row("RX","*PRIVATE_TOKEN",4)]
        result = census(raw)
        self.assertEqual(result["tx_families"]["META_SERIAL"],1)
        self.assertEqual(result["rx_families"]["UNSCOPED_NUMERIC"],1)
        self.assertFalse(result["ecu_read_verified"])
        self.assertFalse(result["vehicle_io"])
        self.assertNotIn("PRIVATE_TOKEN",json.dumps(result))
        self.assertNotIn("123456789",json.dumps(result))

    def test_malformed_and_order(self):
        result=census([row("RX","*1 123",3),row("TX","*200",2),
                       row("RX","bad",4),row("TX","*201",5,"2","1"),
                       row("RX","*0 123",6,"0","0.1"),"null","{"])
        self.assertEqual(result["issues"]["ORDER_OR_TIME"],3)
        self.assertEqual(result["issues"]["INVALID_ROW"],3)
        self.assertEqual(result["rx_families"],{"PREFIX_1":1})

    def test_same_packet_multiple_frames(self):
        result=census([row("RX","*0 1200"),row("RX","*CDP+")])
        self.assertEqual(result["issues"],{})
        self.assertEqual(result["rows"],2)

if __name__ == "__main__":
    unittest.main()
