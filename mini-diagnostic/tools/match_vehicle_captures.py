"""Offline catalog reconciliation. Never emit raw payloads or construct wire requests."""
import argparse
import csv
import json
import re
from collections import Counter, defaultdict
from pathlib import Path


def table(path):
    with open(path, encoding="utf-8-sig", newline="") as src:
        return list(csv.reader(src, delimiter=";"))[1:]


def match(keys, inventory, captures):
    full = {tuple(row[2:6]): row for row in table(inventory)}
    profiles = {tuple(row[1:5]): row[0] for row in table(keys)}
    if not profiles.keys() <= full.keys():
        raise ValueError("Missing complete catalog keys")
    shared = defaultdict(set)
    families = defaultdict(lambda: defaultdict(list))
    mids = defaultdict(list)
    for name, sim, rx, init in profiles:
        brand = re.fullmatch(r"[89]hd(volvo|renault|ren)_(.+)", name.lower())
        mid = re.search(r"mid([0-9]{3})",name.lower())
        if mid and init=="*" and re.fullmatch("[0-9a-fA-F]{2}",rx) and int(rx,16)==int(mid[1]):
            mids[mid[1]].append(name)
        if brand and init != "*" and rx:
            families[(sim,rx,init)]["Volvo" if brand[1]=="volvo" else "Renault"].append(name)
            shared[(brand[2], sim, rx, init)].add("Volvo" if brand[1]=="volvo" else "Renault")
    observations = defaultdict(set)
    totals = Counter()
    for path in captures:
        sessions = {}
        for item in json.loads(Path(path).read_text(encoding="utf-8")):
            dev = item["device"]
            cmd = item["command"]
            reply = item["response"].strip()
            if cmd.startswith(("*63", "*64", "*65", "*66", "*607")):
                sessions.pop(dev, None)
            if cmd.startswith(("*64", "*66")) and reply in ("*2", "*256"):
                sessions[dev] = cmd
            opening = sessions.get(dev)
            if not opening:
                continue
            fields = opening.split("_")
            if opening.startswith("*66A_") and len(fields) >= 5:
                rx = fields[4]
                if not re.fullmatch(r"(18|1C)DA[0-9A-F]{4}", rx):
                    continue
                if fields[3] != rx[:4]+rx[6:]+rx[4:6]:
                    continue
                for key in profiles:
                    pattern = key[3]
                    if key[2] == rx and pattern != "*" and re.fullmatch(
                            re.escape(pattern).replace(r"\*", ".*"), opening[2:]):
                        observations[key].add("open")
                        if cmd == "*608_17_FF_FF" and reply.startswith("*87 "):
                            words = reply.split()
                            if len(words) >= 2 and all(w.isdecimal() and int(w)<=255 for w in words[1:]) and len(words)==2+10*int(words[1]):
                                observations[key].add("list")
                if cmd == "*608_17_FF_FF" and reply.startswith("*87 "):
                    totals["scania_list_frames"] += 1
            if opening.startswith("*64") and len(fields)>3:
                if cmd.startswith("*609_") and re.match(r"^\*\d+ 225( |$)",reply):
                    totals["actros_a1_frames"] += 1
                if "_18_02_FF_FF" in cmd and reply.startswith("*88 "):
                    totals["actros_18_frames"] += 1
            if opening.startswith("*66C_") and cmd.startswith("*606_1_A1_") and reply.startswith("*225 254 "):
                totals["trailer_records"] += 1
    return {"inventory":len(full), "profiles":len(profiles),
            "wildcard_only":sum(key[3]=="*" for key in profiles),
            "observations":dict(totals),
            "mid_candidates":dict(mids),
            "shared_routes":[dict(sim=k[0],rx=k[1],init=k[2],variants=v)
                             for k,v in sorted(families.items()) if len(v)==2],
            "shared_volvo_renault":[key for key,brands in sorted(shared.items()) if len(brands)==2],
            "matches":{profiles[k]:sorted(v) for k,v in observations.items()}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("keys")
    parser.add_argument("inventory")
    parser.add_argument("captures", nargs="+")
    args = parser.parse_args()
    print(json.dumps(match(args.keys,args.inventory,args.captures), indent=2))
