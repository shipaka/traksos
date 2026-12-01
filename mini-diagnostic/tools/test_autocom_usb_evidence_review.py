import unittest
from autocom_usb_evidence_review import report,command
from audit_autocom_usb_completion import audit
from analyze_autocom_usb import analyze

def sample(n=1,success=True,frames=True,value=12345):
    setup=[f"{n}\t0x40\t3\t{value}\t1\t0\t64\t64"]
    completion=audit([f"{n}\t1\t0\t0\t3\t64\t64",
                      f"{n+1}\t1\t3\t{0 if success else 1}\t\t64\t64"])
    envelopes=analyze(["0\t2a3230410d\t","0.1\t\t2a4344502b0d"] if frames else [])
    return setup,completion,envelopes

class UsbEvidenceReviewTest(unittest.TestCase):
    def test_candidate_not_authorization(self):
        r=report(sample(),sample(10))
        self.assertEqual(r["result"],"CANDIDATE_FOR_MANUAL_REVIEW")
        self.assertFalse(r["replay_authorized"])
        self.assertFalse(r["ecu_read_verified"])
        self.assertNotIn("12345",str(r))
    def test_failure_or_missing_frames(self):
        for other in (sample(success=False),sample(frames=False),sample(value=3)):
            self.assertEqual(report(sample(),other)["result"],"NEEDS_MORE_EVIDENCE")
    def test_different_setup_and_completion_counts(self):
        a,b,c=sample()
        b["counts"]["setup"]=2
        self.assertEqual(report((a,b,c),sample())["result"],"NEEDS_MORE_EVIDENCE")
    def test_explicit_device_filter(self):
        args=command("tshark","x",1,5,("frame.number",),"usb.control_stage")
        self.assertIn("usb.bus_id == 1 && usb.device_address == 5 && usb.control_stage",args)
        with self.assertRaises(ValueError):
            command("tshark","x",1,0,("frame.number",),"usb.control_stage")
