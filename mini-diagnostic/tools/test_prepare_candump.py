from decimal import Decimal
import unittest

from prepare_candump import prepare


class PrepareCandumpTest(unittest.TestCase):
    def run_prepare(self, lines, start="0", end="10"):
        return prepare(lines, "can0", Decimal(start), Decimal(end))

    def test_select_bus_and_keep_all_transport(self):
        rows = [
            "(100.000) can0 18F00403#0102030405060708",
            "(100.001) can1 18FECA03#00FF9D000301FFFF",
            "(100.002) can0 18EEFF03#0100602411050891",
            "(100.010) can0 18ECFF03#200A0002FFCAFE00",
            "(100.020) can0 18EBFF03#0100FF9D000301A0",
            "(100.030) can0 18EBFF03#02000402FFFFFFFF",
            "(100.040) can0 18ECFF03#200A0002FFEBFE00",
            "(100.050) can0 18FECA03#00FF9D000301FFFF",
            "(100.060) can0 123#01",
        ]
        data, info = self.run_prepare(rows)
        self.assertEqual(len(data.splitlines()), 6)
        self.assertIn("40 18ECFF03 20 0A 00 02 FF EB FE 00", data)
        self.assertIn("50 18FECA03 00 FF 9D 00 03 01 FF FF", data)
        self.assertEqual(info["filtered_frames"], 2)
        self.assertFalse(info["complete_session_proven"])

    def test_window_explicit_and_never_certified_complete(self):
        data, info = self.run_prepare([
            "(100.000) can0 18ECFF03#200A0002FFCAFE00",
            "(100.100) can0 18EBFF03#0100FF9D000301A0",
        ], "0.05", "0.2")
        self.assertEqual(data, "50 18EBFF03 01 00 FF 9D 00 03 01 A0\n")
        self.assertFalse(info["ecu_read_verified"])

    def test_invalid_or_unsupported_selected_frame(self):
        for frame in ("18FECA03##100", "18FECA03#R8", "18FECA03#123",
                      "38FECA03#01", "FFF#01"):
            with self.subTest(frame=frame), self.assertRaises(ValueError):
                self.run_prepare(["(100.000) can0 " + frame])

    def test_oversize_never_truncates(self):
        rows = [f"({100+i}.000) can0 18FECA03#00FF9D000301FFFF"
                for i in range(513)]
        with self.assertRaisesRegex(ValueError, "ANDROID_LIMIT"):
            self.run_prepare(rows, end="600")

    def test_out_of_order_and_no_diagnostic_frames(self):
        with self.assertRaisesRegex(ValueError, "TIME_ORDER"):
            self.run_prepare(["(2.0) can0 18FECA03#00FF9D000301FFFF",
                              "(1.0) can0 18FECA03#00FF9D000301FFFF"])
        with self.assertRaisesRegex(ValueError, "NO_DIAGNOSTIC"):
            self.run_prepare(["(2.0) can0 18F00403#01"])


if __name__ == "__main__":
    unittest.main()
