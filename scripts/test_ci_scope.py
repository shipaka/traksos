import importlib.util
import subprocess
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("ci_scope", Path(__file__).with_name("ci-scope.py"))
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
A, B = "a" * 40, "b" * 40

class ScopeTests(unittest.TestCase):
    def test_pure_mini(self):
        self.assertTrue(mod.mini_only([b"mini-diagnostic/app/a.kt", b"mini-diagnostic/docs/b.md"]))
    def test_mixed_and_unknown(self):
        for other in (b"server/src/main.ts", b"web/src/main.tsx", b".github/workflows/ci.yml",
                      b"package.json", b"mini-diagnostic-other/a", b"mini-diagnostic", b""):
            self.assertFalse(mod.mini_only([b"mini-diagnostic/app/a.kt", other]))
        self.assertFalse(mod.mini_only([]))
    def test_pr_merge_base_and_no_renames(self):
        calls = []
        def fake(*args):
            calls.append(args)
            return (A + "\n").encode() if args[0] == "merge-base" else b"mini-diagnostic/a\0"
        event = {"pull_request": {"base": {"sha": A}, "head": {"sha": B}}}
        self.assertTrue(mod.classify("pull_request", event, "ignored", fake))
        self.assertEqual(calls, [("merge-base", A, B), ("diff", "--no-renames", "--name-only", "-z", A, B, "--")])
    def test_push_and_manual(self):
        def fake(*args):
            return b"" if args[0] == "merge-base" else b"mini-diagnostic/a\0"
        self.assertTrue(mod.classify("push", {"before": A, "after": B}, B, fake))
        for event, head in [({"before": "0"*40, "after": B}, B), ({"before": A, "after": A}, B), ({}, B)]:
            self.assertFalse(mod.classify("push", event, head, fake))
        self.assertFalse(mod.classify("schedule", {}, B, fake))
        self.assertFalse(mod.classify("workflow_dispatch", {}, B, fake))
    def test_failure_empty_and_cross_directory_move(self):
        event = {"before": A, "after": B}
        def bad(*args):
            raise subprocess.CalledProcessError(1, args)
        self.assertFalse(mod.classify("push", event, B, bad))
        for raw in (b"", b"mini-diagnostic/a", b"mini-diagnostic/a\0server/a\0"):
            self.assertFalse(mod.classify("push", event, B, lambda *args: raw))

if __name__ == "__main__":
    unittest.main()
