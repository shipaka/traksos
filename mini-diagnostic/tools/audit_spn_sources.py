#!/usr/bin/env python3
"""Read-only SPN label/physical-dimension preflight. Never imports or publishes.

Input 1: actual compiled catalog TSV from SpnSourceAuditExportTest (opt-in).
Input 2: CANboat Apache-2.0 JSON at the pinned commit, not a mutable latest URL.
Optional: manually reviewed OEM observation JSON arrays with source URL/scope.
The existing server sharedDtcMassAudit remains the DTC intake/editorial guard;
this tool compares signal metadata only and never translates OEM FMI pairs.
"""
from __future__ import annotations
import argparse, csv, hashlib, json, re
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlparse

CANBOAT_COMMIT = 'f014e1fbb039a84b43e1830dd3921abd2a89d436'
CANBOAT_SHA256 = '4ba7c6e445f7213ce9df56b85c2507e5a45bd709696dea416b8ef77581f545ab'
CANBOAT_URL = f'https://github.com/canboat/canboat/blob/{CANBOAT_COMMIT}/docs/canboat-j1939.json'
UNITS = {'pa':'pressure','kpa':'pressure','mpa':'pressure','bar':'pressure','psi':'pressure','па':'pressure','кпа':'pressure','бар':'pressure',
         'k':'temperature','°c':'temperature','°f':'temperature','celsius':'temperature','kelvin':'temperature',
         'v':'voltage','mv':'voltage','в':'voltage','a':'current','ma':'current','а':'current','%':'ratio',
         'rpm':'rotational_speed','об/мин':'rotational_speed','rad/s':'rotational_speed','m/s':'speed','km/h':'speed','км/ч':'speed',
         's':'time','sec':'time','ms':'time','h':'time','ч':'time','с':'time','l':'volume','л':'volume','m':'length','mm':'length','м':'length','мм':'length',
         'kg/h':'mass_flow','кг/ч':'mass_flow','l/h':'volume_flow','л/ч':'volume_flow','nm':'torque','n·m':'torque'}
NAME_DIMENSIONS = {'temperature':re.compile(r'temperature|температур',re.I),'pressure':re.compile(r'pressure|давлен',re.I)}


def secure_source(url):
    if not isinstance(url,str) or len(url)>2500: return False
    try:
        p=urlparse(url)
        return p.scheme=='https' and bool(p.hostname) and p.username is None and p.password is None
    except ValueError:
        return False


def label_dimensions(label):
    return {d for d,pattern in NAME_DIMENSIONS.items() if pattern.search(label or '')}


def dimensions(row):
    dims=label_dimensions(row.get('label'))
    if row.get('dimension'):dims.add(row['dimension'])
    unit=UNITS.get(str(row.get('unit') or '').strip().lower())
    if unit:dims.add(unit)
    # Distinct known dimensions within one label/metadata are contradictory.
    return dims


def baseline(path):
    with path.open(encoding='utf-8',newline='') as stream:
        reader=csv.DictReader(stream,delimiter='\t')
        if reader.fieldnames!=['spn','label','unit','dimension','source','scope']:
            raise ValueError('bad baseline columns')
        out={}
        for row in reader:
            spn=int(row['spn'])
            if spn in out or not 1<=spn<=516095 or not row['label'].strip():raise ValueError('invalid or duplicate baseline SPN')
            row['spn']=spn;out[spn]=row
    if not out:raise ValueError('empty baseline')
    return out


def canboat_rows(path):
    raw=path.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=CANBOAT_SHA256:raise ValueError('CANboat pin SHA256 mismatch')
    data=json.loads(raw)
    rows=[]
    for pgn in data['PGNs']:
        for field in pgn.get('Fields',[]):
            if 'SPN' not in field:continue
            rows.append({'spn':field['SPN'],'label':field.get('Name',''),'unit':field.get('Unit',''),
                'scope':f'CANboat pinned PGN {pgn["PGN"]}, field {field.get("Order","?")}',
                'pgn':pgn['PGN'],'source':CANBOAT_URL,'kind':'CANboat'})
    return rows


def oem_rows(path):
    rows=json.loads(path.read_text(encoding='utf-8-sig'))
    if not isinstance(rows,list):raise ValueError('OEM observations must be an array')
    if any(not isinstance(r,dict) for r in rows):raise ValueError('OEM observation must be an object')
    return [{'spn':r.get('spn'),'label':r.get('label_ru',''),'unit':r.get('unit',''),'scope':r.get('source_scope',''),
             'source':r.get('source_url',''),'kind':'OEM','source_only_fmi_count':len(r.get('observed_fmi_source_only') or [])}
            for r in rows]


def review(known,candidates):
    groups=defaultdict(list);invalid=[];exact_seen=set();duplicates=0
    for row in candidates:
        row=dict(row)
        spn=row.get('spn')
        # Do not silently coerce strings, floats, bools, or out-of-range values.
        if type(spn) is not int or not 1<=spn<=524286 or not isinstance(row.get('label'),str) or not row['label'].strip():
            invalid.append({'status':'HOLD_INVALID','spn':spn,'publicationReady':False});continue
        source=row.get('source'); scope=row.get('scope')
        if not secure_source(source) or not isinstance(scope,str) or not scope.strip():
            invalid.append({'status':'HOLD_PROVENANCE','spn':spn,'publicationReady':False});continue
        key=json.dumps([spn,row['label'],row.get('unit') or '',source,scope,row.get('pgn'),row.get('kind')],ensure_ascii=False)
        if key in exact_seen:duplicates+=1;continue
        exact_seen.add(key);groups[spn].append(row)
    queue=[]
    for spn,rows in sorted(groups.items()):
        prior=known.get(spn);prior_dims=dimensions(prior) if prior else set()
        candidate_dims=[dimensions(r) for r in rows];all_dims=set().union(*candidate_dims)
        labels={r['label'].strip().casefold() for r in rows}
        if spn>=516096:status='HOLD_OEM_OR_REVISION_RANGE'
        elif len(prior_dims)>1 or any(len(x)>1 for x in candidate_dims) or len(all_dims)>1 or (prior_dims and all_dims and prior_dims!=all_dims):
            status='HOLD_DIMENSION_CONFLICT'
        elif len(labels)>1:status='HOLD_AMBIGUITY'
        elif prior:status='EXISTING_NO_REPLACE'
        else:status='REVIEW_NEW'
        queue.append({'spn':spn,'status':status,'publicationReady':False,
            'baseline':None if prior is None else {'label':prior['label'],'dimensions':sorted(prior_dims),'source':prior.get('source',''),'scope':prior.get('scope','')},
            'candidateDimensions':sorted(all_dims),'candidateCount':len(rows),'observations':rows})
    queue+=invalid
    # The result is a review queue, not a catalogue/import file. No write-back.
    return {'summary':{'baselineCount':len(known),'rawObservations':len(candidates),'duplicateObservations':duplicates,
                       'uniqueSpnGroups':len(groups),'invalidObservations':len(invalid),'statuses':dict(Counter(r['status'] for r in queue)),
                       'oemFmiAssociationsSourceOnly':sum(r.get('source_only_fmi_count',0) for r in candidates),'readyForPublication':0},'queue':queue}


def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('baseline',type=Path);ap.add_argument('pinned_canboat',type=Path)
    ap.add_argument('--oem',type=Path,action='append',default=[]);ap.add_argument('--output',type=Path)
    args=ap.parse_args();known=baseline(args.baseline);candidates=canboat_rows(args.pinned_canboat)
    for path in args.oem:candidates.extend(oem_rows(path))
    result=review(known,candidates)
    if args.output:
        # Explicit review output only; don't overwrite a prior artifact.
        with args.output.open('x',encoding='utf-8') as stream:json.dump(result,stream,ensure_ascii=False,indent=2)
    print(json.dumps(result['summary'],ensure_ascii=False,indent=2))


if __name__=='__main__':main()
