#!/usr/bin/env python3
"""Compare owner-authorized, already-readable diagnostic procedure exports.

Input is our normalization contract, not an Autocom file format. It must be
populated from an actual authorized export, never inferred from profile names,
service numbers, memory scope or another block. No manufacturer data is emitted:
only counts and exact equality fingerprints. No device interface or replay.
"""
import argparse
from collections import defaultdict, Counter
import hashlib
import json
from pathlib import Path
import re
from autocom_clear_profile_matrix import read_csv, text_file, source_pair

MAX_EXPORT=16*1024*1024
MAX_PROFILES=20000
DIGEST=re.compile(r'[0-9a-f]{64}')
STATUS={'present','explicitly_unsupported','unknown'}
GROUPS=('pre','erase','post','read')
CONTEXT=('transport','route','scope','conditions','response_rules')


def digest(value):
    return hashlib.sha256(json.dumps(value,ensure_ascii=False,sort_keys=True,
                          separators=(',',':')).encode()).hexdigest()


def catalog_index(rows):
    by_key={}; refs=set()
    for r in rows:
        k=r['profile_key']; raw_refs=r['source_rows'].split('|'); source={source_pair(x) for x in raw_refs}
        if len(raw_refs)!=len(source) or not DIGEST.fullmatch(k) or not source or k in by_key or refs & source:
            raise ValueError('Invalid or overlapping catalog identity')
        by_key[k]=source;refs.update(source)
    if not by_key:raise ValueError('Empty catalog')
    return by_key


def reject_duplicate_keys(pairs):
    out={}
    for k,v in pairs:
        if k in out:raise ValueError('Duplicate JSON object key')
        out[k]=v
    return out


def load(path):
    if not 0<path.stat().st_size<=MAX_EXPORT:raise ValueError('Export size limit')
    return json.loads(path.read_text(encoding='utf-8-sig'),object_pairs_hook=reject_duplicate_keys)


def nonempty_text(value):
    # The opaque rows remain exact; no trimming, case-folding or byte coercion.
    return isinstance(value,str) and 0<len(value)<=65536 and bool(value.strip())


def text_list(value,nonempty=False):
    return isinstance(value,list) and len(value)<=1000 and (not nonempty or bool(value)) and all(nonempty_text(x) for x in value)


def compare(index, exports):
    records=defaultdict(set); observations=Counter(); sources=set(); entries=0
    erase_only=defaultdict(set); complete=defaultdict(set)
    for export in exports:
        if not isinstance(export,dict) or set(export)!={'schema','source_sha256','records'} or export['schema']!=1:
            raise ValueError('Unsupported export envelope')
        src=export['source_sha256']; rs=export['records']
        if not isinstance(src,str) or not DIGEST.fullmatch(src) or not isinstance(rs,list):raise ValueError('Invalid source')
        if src in sources:raise ValueError('Source supplied twice')
        sources.add(src)
        seen=set()
        for r in rs:
            entries+=1
            if entries>MAX_PROFILES*20 or not isinstance(r,dict):raise ValueError('Record count/type')
            required={'profile_key','source_row','status'}
            if not required<=r.keys():raise ValueError('Missing record fields')
            k=r['profile_key']; status=r['status']; raw_ref=r['source_row']
            if not all(isinstance(x,str) for x in (k,status,raw_ref)):
                raise ValueError('Invalid record identity type')
            ref=source_pair(raw_ref)
            if k not in index or ref not in index[k] or status not in STATUS or (k,ref) in seen:
                raise ValueError('Unbound, duplicate or invalid profile record')
            seen.add((k,ref));observations[k]+=1
            if status!='present':
                if set(r)!=required:raise ValueError('Non-present record cannot have rows/context')
                records[k].add((status,None,None));continue
            if set(r)!=required|{'context','groups'}:raise ValueError('Unexpected present record fields')
            c=r['context'];g=r['groups']
            if (not isinstance(c,dict) or set(c)!=set(CONTEXT) or
                not all(nonempty_text(c[x]) for x in CONTEXT[:3]) or
                not text_list(c['conditions']) or not text_list(c['response_rules'],True)):
                raise ValueError('Missing exact context or response rules')
            if (not isinstance(g,dict) or set(g)!=set(GROUPS) or
                any(not text_list(g[x],x in ('erase','read')) for x in GROUPS)):
                raise ValueError('Missing ordered E/R procedure groups')
            records[k].add((status,digest(g['erase']),digest({'context':c,'groups':g})))
    states=Counter(); results=[]
    for k in sorted(index):
        evidence=records[k]; substantive={r for r in evidence if r[0]!='unknown'}
        state='NO_EXPORT'
        e=f=None
        if len(substantive)>1:state='CONFLICT'
        elif substantive:
            status,e,f=next(iter(substantive))
            state='EXPORTED_ROWS_ONLY' if status=='present' else 'EXPLICIT_UNSUPPORTED_IN_EXPORT'
        elif evidence:state='UNKNOWN_IN_EXPORT'
        if state=='EXPORTED_ROWS_ONLY':
            erase_only[e].add(k); complete[f].add(k)
        states[state]+=1
        results.append({'profile_key':k,'state':state,'source_record_count':observations[k],
                        'erase_rows_fingerprint':e,'full_context_fingerprint':f,'live_authorization':False})
    return {'profiles':len(index),'distinct_declared_sources':len(sources),'records':entries,'states':dict(states),
            'equal_erase_row_groups':sorted(len(x) for x in erase_only.values() if len(x)>1),
            'equal_complete_context_groups':sorted(len(x) for x in complete.values() if len(x)>1),
            'same_rows_are_not_interchangeability':True,'live_authorization':False,'profiles_detail':results}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--queue',type=Path,required=True)
    p.add_argument('--export',type=Path,nargs='*',default=[])
    a=p.parse_args()
    if len(a.export)>20:raise ValueError('Too many exports')
    index=catalog_index(read_csv(text_file(a.queue),('profile_key','source_rows')))
    print(json.dumps(compare(index,[load(x) for x in a.export]),indent=2,ensure_ascii=False))


if __name__=='__main__':
    main()
