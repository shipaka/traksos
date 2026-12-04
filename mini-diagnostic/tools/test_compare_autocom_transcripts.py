import json
import unittest
from compare_autocom_transcripts import compare

def row(n,d,raw,start,end=None):
    return json.dumps({"direction":d,"ascii":raw,"end_packet":n,
                       "start_s":start,"end_s":end or start})+"\n"

class CompareAutocomTranscriptsTest(unittest.TestCase):
    def test_exact_commands_different_values_and_timing(self):
        usb=[row(1,"TX","*200","0"),row(2,"RX","*1 123456789","0.1"),
             row(3,"TX","*20A","0.2"),row(4,"RX","*CDP+","0.3")]
        spp=[row(1,"TX","*200","1"),row(2,"RX","*1 987654321","1.2"),
             row(3,"TX","*20A","1.3"),row(4,"RX","*CDP+","1.6")]
        r=compare(usb,spp)
        self.assertTrue(r["same_tx_family_order"])
        self.assertEqual(r["position_comparison"],{"paired_by_position_only":2,
            "exact_tx_equal":2,"rx_shape_equal":2,"nonempty_exact_rx_equal":1})
        self.assertEqual(r["spp"]["observed_first_rx_gap"]["median_ms"],250.0)
        self.assertFalse(r["same_device_proven"])
        self.assertNotIn("123456789",json.dumps(r))

    def test_changed_order_is_not_aligned(self):
        a=[row(1,"TX","*200","0"),row(2,"TX","*201","1")]
        b=[row(1,"TX","*201","0"),row(2,"TX","*200","1")]
        r=compare(a,b)
        self.assertFalse(r["same_tx_family_order"])
        self.assertEqual(r["position_comparison"],{})

    def test_overlap_unsolicited_and_multiple_responses(self):
        a=[row(1,"RX","*CDP+","0"),row(2,"TX","*20A","0.1","0.2"),
           row(3,"RX","*CDP+","0.15","0.3"),row(4,"RX","*0","0.4"),
           row(5,"TX","*200","0.5")]
        r=compare(a,a)
        f=r["usb"]["flags"]
        self.assertEqual(f["rx_before_first_tx"],1)
        self.assertEqual(f["overlapping_frame_intervals"],1)
        self.assertEqual(f["rx_started_before_tx_completed"],1)
        self.assertEqual(f["windows_with_multiple_rx"],1)
        self.assertEqual(f["windows_without_rx"],1)
        self.assertIsNone(r["usb"]["observed_first_rx_gap"])
        self.assertFalse(r["ecu_read_verified"])

    def test_same_family_is_not_exact_command(self):
        a=[row(1,"TX","*608_21_01","0")]
        b=[row(1,"TX","*608_21_02","0")]
        r=compare(a,b)
        self.assertTrue(r["same_tx_family_order"])
        self.assertEqual(r["position_comparison"]["exact_tx_equal"],0)
        self.assertEqual(r["position_comparison"]["nonempty_exact_rx_equal"],0)

    def test_bad_input_and_no_tx(self):
        good=[row(1,"RX","*0","0")]
        r=compare(good,good)
        self.assertFalse(r["same_tx_family_order"])
        self.assertEqual(r["usb"]["flags"]["no_tx"],1)
        for bad in ([],["{}"],[row(1,"TX","*200","2","1")],
                    [row(2,"TX","*200","0"),row(1,"RX","*0","1")]):
            with self.assertRaises(ValueError):
                compare(bad,good)

if __name__ == "__main__":
    unittest.main()
