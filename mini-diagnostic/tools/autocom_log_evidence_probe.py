#!/usr/bin/env python3
"""Locate ordinary configured Autocom logs and index readable evidence leads.

No modification, vendor execution, protected decoding, hardware I/O or replay.
An isolated row, transport marker, or name co-occurrence is not a procedure or
an exact ECU binding. Never emit diagnostic payloads or personal log text.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET

from autocom_clear_dispatch_audit import row_role
from autocom_clear_name_links import ASCII_NAME
from autocom_clear_profile_matrix import read_csv, scan_text, text_file
from autocom_hd_er_intake import hd_index, trailer_index

CONFIG_LIMIT=256*1024
LOG_LIMIT=64*1024*1024
TOTAL_LIMIT=192*1024*1024
MAX_FILES=32
MAX_LINES=2_000_000
MAX_LINE=65536
MAX_REFS=1000
SAFE_FILES={"Obd.log","AppLog.log","CommunicationHub.log"}
DATE=r"[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}(?:[,.][0-9]{1,6})?"
PIPE=re.compile(r"^"+DATE+r"\s*\|\s*[^|]{1,128}\|\s*(DEBUG|INFO|WARN|ERROR|FATAL|TRACE)\s*\|\s*[^|]{1,256}\|\s*(.*)$")
ROLL=re.compile(r"^"+DATE+r"\s+\[[^\]]{1,128}\]\s+[^\r\n]{1,256}?\s+-\s+(.*)$")
# These are readable-log marker shapes only; no conversion into requests.
DIRECTION=re.compile(r"^(TX|RX|WRITE|READ)\s*[:=]\s*(\*[^\r\n]{1,4096}|(?:[0-9A-Fa-f]{2} ){1,2047}[0-9A-Fa-f]{2})$",re.I)
ATOM=r"A-Za-z0-9_,.\-"


def config_probe(raw):
    if not 0<len(raw)<=CONFIG_LIMIT or b"\0" in raw or re.search(rb"<!\s*(DOCTYPE|ENTITY)",raw,re.I):
        raise ValueError("Unsupported config XML")
    root=ET.fromstring(raw)
    if root.tag!="configuration":
        raise ValueError("Config root")
    log=root.find("log4net")
    if log is None:
        return {"log4net_present":False,"enabled_setting":None,"configured_sources":[]}
    enabled=[(x.findtext("value") or "").strip().casefold() for x in root.iter("setting")
             if x.get("name")=="IsLog4NetEnabled"]
    declared=enabled[0]=="true" if len(enabled)==1 and enabled[0] in ("true","false") else None
    appenders={}
    for app in log.findall("appender"):
        name=app.get("name")
        if not name or name in appenders or len(appenders)>=100:
            raise ValueError("Duplicate or too many appenders")
        appenders[name]=app
    resolution_budget=[1000]
    def resolve(name,seen):
        resolution_budget[0]-=1
        if resolution_budget[0]<0 or len(seen)>16 or name in seen or name not in appenders:
            raise ValueError("Invalid or excessive appender graph")
        app=appenders[name]
        result=[]
        for ref in app.findall("appender-ref"):
            result.extend(resolve(ref.get("ref"),seen|{name}))
        field=app.find("file")
        if field is not None:
            p=field.find("conversionPattern")
            value=p.get("value","") if p is not None else field.get("value","")
            match=re.fullmatch(r"%folder\{ApplicationData\}[\\/]+([A-Za-z]+\.log)",value)
            if match and match[1] in SAFE_FILES:
                pattern=app.find("./layout/conversionPattern")
                layout=pattern.get("value","") if pattern is not None else ""
                mode=("OBD_PIPE" if layout=="%date | %thread | %-5level | %logger | %message%newline" else
                      "ROLLING" if layout=="%date [%thread] %logger - %message%newline" else "OTHER")
                rolling=app.find("rollingStyle")
                style=rolling.get("value") if rolling is not None else None
                result.append({"file":match[1],"folder_hint":"ApplicationData",
                               "layout":mode,"rolling_mode":style if style in {"Size","Once","Date","Composite"} else None})
        return result
    rows=[]
    for logger in log.findall("logger"):
        name=logger.get("name")
        if name not in ("ObdLogger","CommunicationHubLogger"):
            continue
        level=logger.find("level")
        for a in logger.findall("appender-ref"):
            # Emit only whitelisted file names and logger metadata, never arbitrary values.
            for row in resolve(a.get("ref"),set()):
                val=level.get("value","").upper() if level is not None else ""
                rows.append({**row,"logger":name,"level":val if val in {"DEBUG","INFO","WARN","ERROR","FATAL","TRACE","OFF","ALL"} else None})
    # Rolling AppLog file is configured even if the root's appender-ref is absent.
    # Do not claim it is actively attached.
    if "RollingLogFileAppender" in appenders:
        root_logger=log.find("root")
        attached=bool(root_logger is not None and
                      any(x.get("ref")=="RollingLogFileAppender" for x in root_logger.findall("appender-ref")))
        for row in resolve("RollingLogFileAppender",set()):
            rows.append({**row,"logger":"root","direct_root_ref":attached})
    return {"log4net_present":True,"enabled_setting":declared,
            "configured_sources":rows,"runtime_logging_observed":False}


def decode_log(raw):
    # No guessing arbitrary encodings or replacing binary bytes with text.
    if raw.startswith((b"\xff\xfe",b"\xfe\xff")):
        return raw.decode("utf-16")
    if b"\0" in raw:
        raise ValueError("Unrecognized binary log")
    return raw.decode("utf-8-sig")


def bounded_literal(value):
    return re.compile(r"(?<!["+ATOM+r"])"+re.escape(value)+r"(?!["+ATOM+r"])",re.I)


def trailer_patterns(trailers):
    return {k:(bounded_literal(k),bounded_literal(v["module"]),
               [bounded_literal(s.strip()) for s in v["maker"].split(" / ") if s.strip()])
            for k,v in trailers.items()}


def probe_log(raw,hd_names,trailers):
    if not 0<len(raw)<=LOG_LIMIT:
        raise ValueError("Log size limit")
    txt=decode_log(raw)
    counts,roles,directions=Counter(),Counter(),Counter()
    refs=[]
    names=set()
    trailer_hits=set()
    patterns=trailer_patterns(trailers)
    for lineno,line in enumerate(txt.splitlines(),1):
        if lineno>MAX_LINES or len(line)>MAX_LINE:
            raise ValueError("Log line/count limit")
        counts["lines"]+=1
        if not line.strip():
            counts["blank"]+=1
            continue
        if line.strip()=="DateTime | Thread | Level | ClassName | Message":
            counts["headers"]+=1
            continue
        pipe=PIPE.fullmatch(line)
        rolling=ROLL.fullmatch(line)
        if pipe:
            message=pipe[2];kind="OBD_PIPE"
        elif rolling:
            message=rolling[1];kind="ROLLING"
        else:
            # Unknown formats are retained as unclassified, not treated as
            # application messages. Literal name leads can still be counted.
            message=line;kind="UNCLASSIFIED"
        counts["layout_"+kind]+=1
        bits=message.encode("utf-8")
        hits={m[0].decode("ascii") for m in ASCII_NAME.finditer(bits) if m[0].decode("ascii") in hd_names}
        thits={k for k,(ident,module,makers) in patterns.items()
               if ident.search(message) or (module.search(message) and any(m.search(message) for m in makers))}
        names.update(hits);trailer_hits.update(thits)
        role=None
        direction=None
        if kind!="UNCLASSIFIED" and len(message.split())>=5:
            r,_=row_role(message)
            if r.startswith(("R_","E_")):
                role=r;roles[r]+=1
        if kind!="UNCLASSIFIED":
            tx=DIRECTION.fullmatch(message)
            if tx:
                direction=tx[1].upper()
                directions[direction]+=1
        counts["lines_with_hd_name"]+=bool(hits)
        counts["lines_with_trailer_reference_lead"]+=bool(thits)
        counts["role_and_name_same_line"]+=bool(role and hits)
        if role or direction or hits or thits:
            counts["candidate_lines"]+=1
            if len(refs)<MAX_REFS:
                refs.append({"line":lineno,"line_sha256":hashlib.sha256(line.encode("utf-8")).hexdigest(),
                             "layout":kind,"role_marker":role,"direction_marker":direction,
                             "hd_name_count":len(hits),"trailer_reference_count":len(thits)})
    return {"counts":dict(counts),"role_markers":dict(roles),"direction_markers":dict(directions),
            "hd_name_leads":names,"trailer_reference_leads":trailer_hits,
            "candidate_line_refs":refs,"truncated_refs":counts["candidate_lines"]>len(refs)}


def bounded_file(path,limit):
    if not 0<path.stat().st_size<=limit:
        raise ValueError("File size limit")
    data=path.read_bytes()
    if not 0<len(data)<=limit:
        raise ValueError("File changed size")
    return data


def run(config,scan,queue,matrix,logs):
    anchors=read_csv(scan_text(scan),("group","section","row","prot","sim","systemId","init"))
    rows=read_csv(text_file(queue),("profile_key","protocol","sim","catalog_system_id","sections",
                                     "source_rows","clear_rows_state","live_profile_verified"))
    hd_index(anchors,rows)
    names={q["protocol"] for q in rows}
    trailers=trailer_index(matrix)
    config_raw=bounded_file(config,CONFIG_LIMIT)
    result=config_probe(config_raw)
    if len(logs)>MAX_FILES:
        raise ValueError("Log file count limit")
    files=[]
    source_hashes=set()
    total=0
    hits=set();thits=set()
    for path in logs:
        raw=bounded_file(path,LOG_LIMIT)
        total+=len(raw)
        if total>TOTAL_LIMIT:
            raise ValueError("Total log input limit")
        sha=hashlib.sha256(raw).hexdigest()
        if sha in source_hashes:
            files.append({"file":path.name,"sha256":sha,"duplicate":True})
            continue
        source_hashes.add(sha)
        try:
            item=probe_log(raw,names,trailers)
        except UnicodeError:
            files.append({"file":path.name,"sha256":sha,"status":"UNSUPPORTED_TEXT_ENCODING"})
            continue
        hits.update(item.pop("hd_name_leads"));thits.update(item.pop("trailer_reference_leads"))
        files.append({"file":path.name,"sha256":sha,"bytes":len(raw),**item})
    return {"config_sha256":hashlib.sha256(config_raw).hexdigest(),"config":result,
            "hd_profiles_checked":len(rows),"hd_distinct_names":len(names),"trailer_reference_count":len(trailers),
            "log_files":files,"hd_distinct_name_leads":len(hits),
            "hd_profile_name_leads":sum(q["protocol"] in hits for q in rows),
            "hd_profile_name_lead_keys":sorted(q["profile_key"] for q in rows if q["protocol"] in hits),
            "trailer_reference_name_leads":len(thits),"trailer_reference_name_lead_ids":sorted(thits),
            "exact_read_procedures_added":0,
            "exact_erase_procedures_added":0,"live_authorization":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for n in ("config","scan-zip","hd-queue","trailer-matrix"):
        parser.add_argument("--"+n,type=Path,required=True)
    parser.add_argument("--log",type=Path,nargs="*",default=[])
    a=parser.parse_args()
    print(json.dumps(run(a.config,a.scan_zip,a.hd_queue,a.trailer_matrix,a.log),ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
