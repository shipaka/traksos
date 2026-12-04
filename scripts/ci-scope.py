"""Conservative CI routing: only a nonempty Mini-only diff can skip platform CI."""
import json
import os
import re
import subprocess
from pathlib import Path

SHA = re.compile(r"[0-9a-f]{40}\Z")

def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL)

def mini_only(paths):
    return bool(paths) and all(
        path.startswith(b"mini-diagnostic/") and len(path) > len(b"mini-diagnostic/")
        for path in paths
    )

def revision(value):
    return isinstance(value, str) and SHA.fullmatch(value) and value != "0" * 40

def classify(event_name, event, head, git_command=git):
    """Return False (full platform) for unknown, empty or unverifiable diffs."""
    try:
        if event_name == "pull_request":
            pr = event["pull_request"]
            base, head = pr["base"]["sha"], pr["head"]["sha"]
            if not (revision(base) and revision(head)):
                return False
            base = git_command("merge-base", base, head).decode("ascii").strip()
        elif event_name == "push":
            base = event["before"]
            if not (revision(base) and revision(head)) or event["after"] != head:
                return False
            git_command("merge-base", "--is-ancestor", base, head)
        else:
            return False
        if not (revision(base) and revision(head)):
            return False
        # --no-renames represents both sides of cross-directory moves.
        raw = git_command("diff", "--no-renames", "--name-only", "-z", base, head, "--")
        if not raw or not raw.endswith(b"\0"):
            return False
        return mini_only(raw[:-1].split(b"\0"))
    except (KeyError, TypeError, ValueError, UnicodeError, OSError, subprocess.SubprocessError):
        return False

def main():
    try:
        event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
        result = classify(os.environ["GITHUB_EVENT_NAME"], event, os.environ["GITHUB_SHA"])
    except (OSError, KeyError, ValueError):
        result = False
    value = "true" if result else "false"
    print("mini_only=" + value)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        output.write("mini_only=" + value + "\n")

if __name__ == "__main__":
    main()
