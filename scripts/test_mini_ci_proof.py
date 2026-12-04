import importlib.util
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("mini_proof", Path(__file__).with_name("wait-for-mini-ci.py"))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

class ProofTests(unittest.TestCase):
    def run_row(self, number, sha="a"*40, event="push", branch="main", status="completed", conclusion="success"):
        return dict(id=number, created_at="2026-12-04T00:00:00Z", head_sha=sha,
                    event=event, head_branch=branch, status=status, conclusion=conclusion)
    def test_exact_latest(self):
        rows = [self.run_row(1), self.run_row(2, status="in_progress", conclusion=None),
                self.run_row(3, sha="b"*40), self.run_row(4, event="pull_request"),
                self.run_row(5, branch="other")]
        self.assertEqual(mod.select_run(rows, "a"*40, "push", "main")["id"], 2)
        self.assertIsNone(mod.select_run(rows, "c"*40, "push", "main"))
    def test_actual_success_required(self):
        jobs = [dict(name=name, status="completed", conclusion="success") for name in sorted(mod.REQUIRED)]
        self.assertTrue(mod.actual_proof(self.run_row(1), jobs))
        self.assertFalse(mod.actual_proof(self.run_row(1), jobs[:-1]))
        jobs[0]["conclusion"] = "skipped"
        self.assertFalse(mod.actual_proof(self.run_row(1), jobs))
        self.assertFalse(mod.actual_proof(self.run_row(1, conclusion="failure"), jobs))

if __name__ == "__main__":
    unittest.main()
