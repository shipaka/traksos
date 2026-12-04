import json
import unittest
from autocom_ftdi_control_audit import classify,audit

def setup(typ,req,value=0,index=0,length=0):
    return bytes([typ,req])+value.to_bytes(2,"little")+index.to_bytes(2,"little")+length.to_bytes(2,"little")

class ControlAuditTest(unittest.TestCase):
    def test_reset_and_purge_not_ecu(self):
        for v,label in [(0,"UART_RESET"),(1,"PURGE_RX"),(2,"PURGE_TX"),(3,"UNKNOWN_RESET")]:
            self.assertEqual(classify(setup(64,0,v)),label)

    def test_transport_control(self):
        for req,label in [(1,"MODEM_LINES"),(2,"FLOW_CONTROL"),(3,"UART_BAUD_DIVISOR"),
                          (4,"UART_FORMAT"),(9,"LATENCY_TIMER"),(11,"BITMODE")]:
            self.assertEqual(classify(setup(64,req)),label)

    def test_direction_and_length(self):
        self.assertEqual(classify(setup(192,5,length=2)),"MODEM_STATUS")
        self.assertEqual(classify(setup(64,5)),"UNKNOWN_VENDOR_OUT")
        self.assertEqual(classify(setup(64,3,length=1)),"UNEXPECTED_CONTROL_LENGTH")
        self.assertEqual(classify(setup(128,6,length=18)),"OTHER_USB_SETUP")

    def test_completion_and_privacy(self):
        rows=[(0,setup(64,3,value=12345),"SUCCESS"),
              (1,setup(64,3,value=12345),"FAILED"),
              (2,setup(64,3,value=12345),"UNOBSERVED")]
        r=audit(rows)
        self.assertEqual(len(r["counts"]),3)
        self.assertNotIn("12345",json.dumps(r))
        self.assertFalse(r["relay_mapping_verified"])
        self.assertFalse(r["vehicle_io"])

    def test_invalid_rows(self):
        for rows in ([],[(1,b"bad","SUCCESS")],[(1,setup(64,0),"UNKNOWN")],
                     [(2,setup(64,0),"SUCCESS"),(1,setup(64,0),"SUCCESS")]):
            with self.assertRaises(ValueError):
                audit(rows)

if __name__=="__main__":
    unittest.main()
