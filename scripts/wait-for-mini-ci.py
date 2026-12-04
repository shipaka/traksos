"""Wait for actual Mini CI proof on the exact revision; never accept skipped jobs."""
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

REQUIRED = {"demo", "visual-review", "reference-export", "bench-firmware"}

def select_run(runs, sha, event_name, branch):
    matches = [r for r in runs if r.get("head_sha") == sha and r.get("event") == event_name
               and r.get("head_branch") == branch]
    return max(matches, key=lambda r: (r["created_at"], r["id"]), default=None)

def actual_proof(run, jobs):
    if run.get("status") != "completed" or run.get("conclusion") != "success":
        return False
    return all(any(j.get("name") == name and j.get("status") == "completed" and
                   j.get("conclusion") == "success" for j in jobs) for name in REQUIRED)

def api(path, query=None):
    url = os.environ.get("GITHUB_API_URL", "https://api.github.com") + path
    if query:
        url += "?" + urllib.parse.urlencode(query)
    request = urllib.request.Request(url, headers={
        "Authorization": "Bearer " + os.environ["GH_TOKEN"],
        "Accept": "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "traksos-mini-ci-gate",
    })
    with urllib.request.urlopen(request, timeout=20) as response:
        return json.load(response)

def main():
    event_name = os.environ["GITHUB_EVENT_NAME"]
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    if event_name == "pull_request":
        sha, branch = event["pull_request"]["head"]["sha"], event["pull_request"]["head"]["ref"]
    elif event_name == "push":
        sha, branch = os.environ["GITHUB_SHA"], os.environ["GITHUB_REF_NAME"]
    else:
        raise SystemExit("Mini-only gate is only valid for a PR or push")
    repo = os.environ["GITHUB_REPOSITORY"]
    deadline = time.monotonic() + 32 * 60
    while time.monotonic() < deadline:
        try:
            runs = api("/repos/" + repo + "/actions/workflows/mini-diagnostic-pr.yml/runs",
                       {"head_sha": sha, "event": event_name, "per_page": 100})["workflow_runs"]
            run = select_run(runs, sha, event_name, branch)
            if run is not None and run.get("status") == "completed":
                if run.get("conclusion") != "success":
                    raise SystemExit("Mini CI did not pass: " + str(run.get("conclusion")))
                jobs = api("/repos/" + repo + "/actions/runs/" + str(run["id"]) + "/jobs",
                           {"filter": "latest", "per_page": 100})["jobs"]
                if not actual_proof(run, jobs):
                    raise SystemExit("Mini CI lacks successful required jobs")
                print("Verified exact Mini CI run", run["id"], "for", sha)
                return
            print("Waiting for exact Mini CI", sha, run.get("status") if run else "not created", flush=True)
        except (urllib.error.URLError, TimeoutError, ValueError, KeyError) as error:
            print("Mini CI proof temporarily unavailable:", type(error).__name__, flush=True)
        time.sleep(30)
    raise SystemExit("Timed out without verified Mini CI proof")

if __name__ == "__main__":
    main()
