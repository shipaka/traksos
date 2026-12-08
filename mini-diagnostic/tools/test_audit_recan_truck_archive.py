import io
import tarfile
import tempfile
from pathlib import Path
import unittest
from audit_recan_truck_archive import audit, audit_archive

def row(t,bus,ident,data):
    return f"{t},{bus},{ident},{len(data)},".encode()+b"".join(f"{b:08b}".encode() for b in data)+b"\r\n"

class RecanAuditTest(unittest.TestCase):
    def test_request_and_two_buses(self):
        r=audit([row("1.1","can1","18EA0027",bytes.fromhex("E5FE00")),
                 row("1.2","can0","7DF",bytes.fromhex("0201000000000000")),
                 row("1.3","can1","18FECA00",bytes(8))])
        self.assertEqual(r["requested_pgns"],{"can1:27>00:0FEE5:len3":1})
        self.assertEqual(r["dm_shapes"],{"dm1:can1:00:zero_dtc_bytes":1})
        self.assertEqual(r["counts"]["obd_id_candidate"],1)
        self.assertFalse(r["no_faults_verified"])
    def test_bad_rows_and_timestamp(self):
        r=audit([row("2","can0","123",bytes(8)),row("1","can0","123",bytes(8)),
                 b"3,can0,123,8,0011\n",row("4","can0","FFF",bytes(8))])
        self.assertEqual(r["counts"]["invalid"],2)
        self.assertEqual(r["counts"]["time_reversal"],1)
    def test_bam_candidate_not_assembled(self):
        r=audit([row("1","can1","18ECFF00",bytes.fromhex("201002FFE3FE0000"))])
        # Synthetic malformed declaration is counted, never promoted to a complete session.
        self.assertEqual(r["counts"]["tp_cm"],1)
        self.assertFalse(r["ecu_read_verified"])
    def test_archive_roundtrip_and_extra_member(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"raw.tar.gz"
            content=row("1","can0","123",bytes(8))
            for extra in (False,True):
                with tarfile.open(p,"w:gz") as t:
                    m=tarfile.TarInfo("raw.csv");m.size=len(content);t.addfile(m,io.BytesIO(content))
                    if extra:
                        m=tarfile.TarInfo("unexpected");t.addfile(m,io.BytesIO())
                if extra:
                    with self.assertRaises(ValueError):audit_archive(p)
                else:self.assertEqual(audit_archive(p)["counts"]["rows"],1)

if __name__=="__main__":
    unittest.main()
