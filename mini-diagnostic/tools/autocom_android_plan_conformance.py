#!/usr/bin/env python3
"""Offline cross-check of seven list plans and two probe-only plans against original USB pairs.

Reports frame positions and counts, never commands, identity payloads, ignition
state, vehicle authorization or new candidate routes. No adapter I/O.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re

from autocom_clear_recorded_index import read_profiles, trace_pairs, list_pair, make_pair
from autocom_clear_source_audit import MAX_INPUT, RESET, SETUP, route_data, decimal_reply, list_result
from compare_cdp_sessions import frames, payload

SOURCE_NAMES = ("AddressedFaultRead.kt", "AddressedPrecheck.kt", "Mp3Snapshot.kt",
                "CdpActrosMp3RecordedReply.java")
PROFILE_NAMES = frozenset(("MR", "BS", "GS", "FR", "GM", "INS", "EAPU", "SUSPENSION", "FM"))
PROBE_ONLY = frozenset(("SUSPENSION","FM"))
CMD = r'"(\*[^"]+)"'


def source(path):
    if not 0 < path.stat().st_size <= 256 * 1024:
        raise ValueError("Unexpected source size")
    return path.read_text(encoding="utf-8")


def exactly(pattern, text):
    hits = re.findall(pattern, text, re.S)
    if len(hits) != 1:
        raise ValueError("Unsupported source declaration")
    return hits[0]


def rows(body):
    return [s.strip() for s in body.splitlines() if s.strip() and not s.strip().startswith("//")]


def extract_plans(directory):
    """Recognize only the current closed declaration grammar; fail on drift."""
    texts = {name: source(directory/name) for name in SOURCE_NAMES}
    snapshot = texts["Mp3Snapshot.kt"]
    body = exactly(r"internal enum class Mp3Snapshot\([^\n]*\)\s*\{(.*?);", snapshot)
    entries = {}
    for line in rows(body+";"):
        m = re.fullmatch(r'([A-Z]+)\("[^"]+","[0-9A-F]{2}",'+CMD+','+CMD+r',listOf\([0-9,]+\)\)[,;]', line)
        if not m or m[1] in entries:
            raise ValueError("Unexpected snapshot declaration")
        entries[m[1]] = {"init":m[2], "close":m[3]}
    if set(entries) != {"MR", "BS", "GS"}:
        raise ValueError("Snapshot set changed")
    for prop, base in (("identificationInit", "init"), ("identificationClose", "close")):
        override, value = exactly(r'val '+prop+r' get\(\)=if\(this==([A-Z]+)\) '+CMD+r' else '+base+r'\b', snapshot)
        if override not in entries:
            raise ValueError("Unknown snapshot override")
        for key in entries:
            entries[key][prop] = value if key == override else entries[key][base]

    def resolve(token, name, plan):
        if re.fullmatch(CMD, token):
            return token[1:-1]
        m = re.fullmatch(r"Mp3Snapshot\.([A-Z]+)\.(\w+)", token)
        if m and m[1] == name and m[1] in entries and m[2] in entries[m[1]]:
            return entries[m[1]][m[2]]
        if token in ("p.opening", "p.closing") and token[2:] in plan:
            return plan[token[2:]]
        raise ValueError("Unsupported command reference")

    driver = texts["AddressedFaultRead.kt"]
    body = exactly(r"internal enum class AddressedFaultProfile\(.*?\)\s*\{(.*?);", driver)
    profiles = read_profiles(directory/"CdpActrosMp3RecordedReply.java")
    by_name = {v["profile"]:(k,v) for k,v in profiles.items()}
    plans = {}
    # Preserve the nine legacy audit rows. Independently validate the 28 Dec
    # layouts, including the 81 ID / 80 list distinction for address 91.
    # No proof of a close for 1A/32, or for the list openings of 07/98.
    direct = "07 97 98 1A 9D A1 13 20 91 3D 32".split()
    pending = set(direct)
    for line in rows(body+";"):
        if line.startswith("ECU_"):
            m = re.fullmatch(r'ECU_([0-9A-F]{2})\(AddressedVehicle\.ACTROS_MP3_2013,"[^"]+",'+CMD+','+r'"(\*[^"]*|)",CdpActrosMp3RecordedReply\.Profile\.([A-Z]+),'+CMD+r'\)[,;]', line)
            if not m or m[1] not in pending:
                raise ValueError("Unexpected direct list binding")
            a, opening, closing, fmt, request = m.groups()
            pending.remove(a)
            step = "64B" if a in ("07", "A1") else "644"
            expected = f"*{step}_07_81_{a}_F2_3E"
            if a in ("91", "32"):
                expected = f"*644_07_80_{a}_F2_02_3E_01"
            query = f"*608_84_{a}_F2_18_02_FF_FF"
            if a in ("91", "32"):
                query = f"*608_80_{a}_F2_04_18_02_FF_FF"
            if a in ("07", "A1"):
                query = f"*609_114_3_87_{a}_F2_A1_FF_FF_FF_FF_FF_FF"
            close = "" if a in ("1A","32") else f"*607_81_{a}_F2_82"
            if a == "91":
                close = "*607_80_91_F2_01_82"
            if (opening, closing, fmt, request) != (expected, close, "MR" if a in ("07", "A1") else "GM", query):
                raise ValueError("Direct list binding changed")
            continue
        m = re.fullmatch(r'([A-Z]+)\(AddressedVehicle\.ACTROS_MP3_2013,"[^"]+",([^,]+),([^,]+),CdpActrosMp3RecordedReply\.Profile\.([A-Z]+)\)[,;]', line)
        if not m or m[1] != m[4] or m[1] in plans or m[1] not in by_name:
            raise ValueError("Profile binding changed")
        name, opening, closing, _ = m.groups()
        request, profile = by_name[name]
        plans[name] = {"opening":resolve(opening, name,{}),"closing":resolve(closing,name,{}),
                       "request":request,"format":profile}
    if pending or set(plans) != PROFILE_NAMES or driver.count("val request get()=fieldRequest ?: format.request") != 1:
        raise ValueError("Addressed profile set/getter changed")
    pre = texts["AddressedPrecheck.kt"]
    if pre.count('val commands=listOf(opening)+List(copies){query}+listOf(closing,"*203","*203")') != 1:
        raise ValueError("Precheck order changed")
    if pre.count("val copies:Int=1, private val f186:Boolean=false") != 1:
        raise ValueError("Precheck defaults changed")
    body = exactly(r"fun forProfile\(p:AddressedFaultProfile\):AddressedPrecheck=when\(p\)\{(.*?)\}", pre)
    clean = re.sub(r"\s+", "", body)
    guard = 'AddressedFaultProfile.ECU_1A,AddressedFaultProfile.ECU_32->error("Archiveonly")'
    for a in ("07","A1","97","98","9D","13","20","91","3D"):
        probe = ('"*644_07_81_91_F2_3E"' if a=="91" else 'p.opening')
        end = ('"*607_81_91_F2_82"' if a=="91" else 'p.closing')
        if a in ("07","A1"):
            query, option = f'*608_87_{a}_F2_21_03_FF_FF_FF_FF_FF', ''
        else:
            query, option = f'*608_83_{a}_F2_22_F1_86', ',f186=true'
        guard += f'AddressedFaultProfile.ECU_{a}->AddressedPrecheck({probe},"{query}",{end}{option})'
    if not clean.startswith(guard):
        raise ValueError("Field precheck mismatch")
    clean = clean[len(guard):]
    pattern = r"AddressedFaultProfile\.([A-Z]+)->AddressedPrecheck\(([^,]+),([^,]+),([^,)]+)(?:,(2|f186=true))?\)"
    matches = list(re.finditer(pattern, clean))
    if "".join(m[0] for m in matches) != clean or len(matches) != len(plans):
        raise ValueError("Precheck mapping changed")
    seen=set()
    for m in matches:
        name, opening, query, closing, option=m.groups()
        if name in seen or name not in plans:
            raise ValueError("Duplicate or unknown precheck")
        seen.add(name)
        p=plans[name]
        p.update(preopen=resolve(opening,name,p),query=resolve(query,name,p),
                 preclose=resolve(closing,name,p),copies=2 if option=="2" else 1,
                 f186=option=="f186=true")
        routes=[route_data(p[k]) for k in ("preopen","query","opening","request")]
        if not all(routes) or len({(d[2],d[3]) for d in routes})!=1:
            raise ValueError("Profile peer differs")
        if routes[0][0] not in SETUP or routes[2][0] not in SETUP or routes[1][0]!="*608":
            raise ValueError("Unexpected route class")
        for ck,ok in (("preclose","preopen"),("closing","opening")):
            family,*parts=p[ck].split("_")
            target,tester,body=payload(parts)
            if (family!="*607" or (target,tester)!=routes[0][2:4] or
                parts[0]!=p[ok].split("_")[2] or body!=[0x82]+[255]*(len(body)-1)):
                raise ValueError("Close does not match opening")
    return plans


def ref(p):
    return {"tx":p["tx"],"rx":p["rx"]}


def canonical_bytes(raw):
    if not re.fullmatch(r"\*(0|[1-9][0-9]{0,2})( (0|[1-9][0-9]{0,2}))+",raw):
        return None
    return decimal_reply(raw)


def status(p, busy):
    m=re.fullmatch(r"\*([01]) ([0-9]{1,4})",p["reply"])
    return p["cmd"]=="*203" and bool(m and int(m[1])==busy and 0<int(m[2])<=6000)


def echo(p, f186):
    r=canonical_bytes(p["reply"])
    prefix=(98,241,134) if f186 else (97,3)
    return bool(r and len(r)==(19 if f186 else 7) and tuple(r[:len(prefix)])==prefix)


def check_list(p, plan):
    r=canonical_bytes(p["reply"])
    if not r or len(p["reply"])>255:
        return False
    d=route_data(p["cmd"])
    if not list_pair(p,{plan["request"]:plan["format"]},list_result(d[0],d[1],d[4],r))["profile_match"]:
        return False
    # Match the checked-in Java parser's additional zero/duplicate and
    # decimal code-component restrictions; this is a Python model, not JVM execution.
    width=plan["format"]["width"]
    keys=[tuple(r[i:i+2]) for i in range(2,len(r),width)]
    return ((0,0) not in keys and len(set(keys))==len(keys) and
            (width==3 or all(max(k)<=99 for k in keys)))


def exact_close_after(pairs, start, plan):
    """Find only the first same-scope close, not across a reset or orphan."""
    peer=route_data(plan["opening"])[2:4]
    for i,p in enumerate(pairs[start:]):
        if p["cmd"] is None:
            break
        if p["cmd"].split("_")[0] in RESET:
            if p["cmd"]==plan["closing"] and p["reply"]=="*1":
                return {"position":"immediate" if i==0 else "later", "intervening_pairs":i,**ref(p)}
            break
        d=route_data(p["cmd"])
        if not ((d and d[2:4]==peer) or status(p,1)):
            break
    return {"position":"unconfirmed"}


def component_matches(observations, plans):
    """Report contiguous partial evidence separately. Never join separate sessions."""
    devices=defaultdict(list)
    for dev,tx,rx,cmd,reply in observations:
        if devices[dev] and rx<=devices[dev][-1]["rx"]:
            raise ValueError("Nonmonotonic response frames")
        devices[dev].append(make_pair(tx,rx,cmd,reply))
    result=[]
    for dev,pairs in devices.items():
        for name,p in plans.items():
            n=p["copies"]
            for i,first in enumerate(pairs):
                if first["reply"]!="*2":
                    continue
                q=pairs[i:i+n+4]
                if (len(q)==n+4 and first["cmd"]==p["preopen"] and
                    all(x["cmd"]==p["query"] and echo(x,p["f186"]) for x in q[1:n+1]) and
                    len({x["reply"] for x in q[1:n+1]})==1 and
                    q[n+1]["cmd"]==p["preclose"] and q[n+1]["reply"]=="*1" and
                    status(q[n+2],0) and status(q[n+3],0)):
                    result.append({"profile":name,"device":dev,"part":"probe_closed_two_idle",
                                   "start":ref(first),"end":ref(q[-1])})
                if (name not in PROBE_ONLY and len(q)>=3 and first["cmd"]==p["opening"] and
                    status(q[1],1) and q[2]["cmd"]==p["request"] and check_list(q[2],p)):
                    result.append({"profile":name,"device":dev,"part":"direct_through_list",
                                   "start":ref(first),"end":ref(q[2])})
    return result


def audit(observations, plans):
    devices=defaultdict(list)
    for dev,tx,rx,cmd,reply in observations:
        if devices[dev] and rx<=devices[dev][-1]["rx"]:
            raise ValueError("Nonmonotonic response frames")
        devices[dev].append(make_pair(tx,rx,cmd,reply))
    result=[]
    rejects=[]
    for dev,pairs in devices.items():
        for name,plan in plans.items():
            if name in PROBE_ONLY:
                continue  # Never attribute a list read to a link-only choice.
            n=plan["copies"]
            prefix=[plan["preopen"]]+[plan["query"]]*n
            commands=prefix+[plan["preclose"],"*203","*203",plan["opening"],"*203",plan["request"]]
            for i,first in enumerate(pairs):
                if first["cmd"]!=commands[0] or first["reply"]!="*2":
                    continue
                q=pairs[i:i+len(commands)]
                if len(q)>1 and q[1]["cmd"]==plan["query"] and q[1]["reply"]=="*!":
                    # The app stops on the first rejection; the original can repeat.
                    close_at=i+2
                    while close_at<len(pairs) and pairs[close_at]["cmd"]==plan["query"] and pairs[close_at]["reply"]=="*!":
                        close_at+=1
                    close=pairs[close_at] if close_at<len(pairs) else None
                    rejects.append({"profile":name,"device":dev,"opening":ref(first),
                                    "first_rejection":ref(q[1]),"rejected_copies":close_at-i-1,
                                    "observed_close_confirmed":bool(close and close["cmd"]==plan["preclose"] and close["reply"]=="*1")})
                if [x["cmd"] for x in q]!=commands:
                    continue
                checks=q[1:n+1]
                close,idle1,idle2,opened,busy,dlist=q[n+1:]
                if (not all(echo(x,plan["f186"]) for x in checks) or
                    len({x["reply"] for x in checks})!=1 or close["reply"]!="*1" or
                    not status(idle1,0) or not status(idle2,0) or opened["reply"]!="*2" or
                    not status(busy,1) or not check_list(dlist,plan)):
                    continue
                result.append({"profile":name,"device":dev,"preopen":ref(first),
                               "precheck_copies":n,"preclose":ref(close),
                               "idle_statuses":[ref(idle1),ref(idle2)],
                               "list_open":ref(opened),"list":ref(dlist),
                               "list_close":exact_close_after(pairs,i+len(commands),plan)})
    return result,rejects


def capture(path, devices, plans):
    if not 0<path.stat().st_size<=MAX_INPUT:
        raise ValueError("Capture size")
    rows=[]
    for row in frames(path,devices):
        if len(rows)>=100000:
            raise ValueError("Too many lines")
        rows.append(row)
    observations=list(trace_pairs(rows))
    result,rejects=audit(observations,plans)
    components=component_matches(observations,plans)
    digest=hashlib.sha256(path.read_bytes()).hexdigest()
    return tuple([{"capture":path.name,"capture_sha256":digest,**x} for x in seq] for seq in (result,rejects,components))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--capture-a",type=Path,required=True)
    parser.add_argument("--capture-b",type=Path,required=True)
    parser.add_argument("--source-dir",type=Path,required=True)
    a=parser.parse_args()
    plans=extract_plans(a.source_dir)
    x,y,parts_a=capture(a.capture_a,{9,14},plans)
    u,v,parts_b=capture(a.capture_b,{5},plans)
    result,rejects=x+u,y+v
    print(json.dumps({"source_sha256":{n:hashlib.sha256((a.source_dir/n).read_bytes()).hexdigest() for n in SOURCE_NAMES},
                      "plans":len(plans),"observed_matches":len(result),
                      "probe_only":sorted(PROBE_ONLY),"components":parts_a+parts_b,
                      "by_profile":dict(Counter(r["profile"] for r in result)),
                      "closure":dict(Counter(r["list_close"]["position"] for r in result)),
                      "rejections":len(rejects),"matches":result,"rejected":rejects,
                      "ignition_verified":False,"live_authorization":False},indent=2))


if __name__=="__main__":
    main()
