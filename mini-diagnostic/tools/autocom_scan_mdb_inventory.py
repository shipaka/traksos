#!/usr/bin/env python3
"""Inventory the *provided* open Scan.mdb record layout, offline only.

This is a deliberately bounded physical-record audit of the supplied Jet
file/table and its exact export anchors, not a general MDB engine or a
claim about logical page usage, active model coverage or command capability.
No protected database decoding, deletion recovery, DLL execution or TX.
"""
import argparse
from collections import Counter, defaultdict
import csv
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import re
from autocom_clear_profile_matrix import read_csv, scan_text, text_file, source_pair
from autocom_clear_source_audit import pairs, route_data, clear_form, RESET, SETUP, decimal_reply
from compare_cdp_sessions import frames
from autocom_init_group_audit import physical_header

PAGE=4096
OWNER=323  # physical data-page owner of the verified six-column Scan export
MAX_DB=32*1024*1024
MAX_RECORDS=20000
FIELDS=['profile_key','protocol','sim','catalog_system_id','sections','source_rows',
        'catalog_scope','catalog_state','physical_occurrences','init_family',
        'init_sha256','clear_rows_state','live_profile_verified']


def number(data,offset,width=2):
    if offset<0 or offset+width>len(data):raise ValueError('Integer outside record')
    return int.from_bytes(data[offset:offset+width],'little')


def ascii_field(data):
    # The supplied records contain ASCII-only fields in either observed
    # representation. Reject other encodings instead of guessing.
    try:
        value=data[2:].decode('ascii') if data.startswith(b'\xff\xfe') else data.decode('utf-16le')
    except UnicodeError as e:raise ValueError('Unsupported field encoding') from e
    if not value or len(value)>256 or not re.fullmatch(r'[ -~]+',value):raise ValueError('Unsupported field content')
    return value


@dataclass(frozen=True)
class Record:
    row:int
    sim:str
    init:str
    system:str
    prot:str
    section:str
    @property
    def key(self):return (self.prot,self.sim,self.system,self.init)
    @property
    def section_key(self):return (self.section,*self.key)
    @property
    def hd(self):return bool(re.fullmatch(r'[89]hd[A-Za-z0-9_-]+',self.prot))


def parse_record(data):
    if len(data)<23 or number(data,0)!=6 or number(data,len(data)-3)!=4 or data[-1]!=63:
        raise ValueError('Unexpected six-column record layout')
    end,s4,s3,s2,s1=[number(data,len(data)-13+2*i) for i in range(5)]
    if not 10==s1<s2<s3<s4<end==len(data)-13:raise ValueError('Bad variable-column offsets')
    init,system,prot,section=[ascii_field(data[i:j]) for i,j in zip((s1,s2,s3,s4),(s2,s3,s4,end))]
    sim=number(data,2,4);row=number(data,6,4)
    if not 0<=sim<=255 or row==0 or not re.fullmatch(r'[0-9]{3}',section):raise ValueError('Invalid record identity')
    if not re.fullmatch(r'[A-Za-z0-9_,.-]+',prot) or not re.fullmatch(r'[A-Za-z0-9_-]+',system):raise ValueError('Unexpected catalog identifier')
    return Record(row,str(sim),init,system,prot,section)


def parse_database(data):
    if (not PAGE<=len(data)<=MAX_DB or len(data)%PAGE or
        data[:20]!=b'\x00\x01\x00\x00Standard Jet DB\x00' or number(data,20,4)!=1):
        raise ValueError('Unexpected supplied Jet header or size')
    records={};owner_pages=0
    for pos in range(PAGE,len(data),PAGE):
        page=data[pos:pos+PAGE]
        if page[0]!=1 or number(page,4,4)!=OWNER:continue
        owner_pages+=1
        count=number(page,12);floor=14+count*2;end=PAGE
        if not 1<=count<=2041 or floor>=PAGE:raise ValueError('Invalid table slot count')
        for slot in range(count):
            value=number(page,14+2*slot)
            if value&0xf000:raise ValueError('Flagged slot: unsupported; no deleted-row recovery')
            if not floor<=value<end:raise ValueError('Invalid row geometry')
            record=parse_record(page[value:end]);end=value
            if record.row in records or len(records)>=MAX_RECORDS:raise ValueError('Duplicate row ID or row limit')
            records[record.row]=record
    if not records:raise ValueError('No matching physical table rows')
    return records,owner_pages


def id_runs(ids):
    values=sorted(ids)
    if not values:return []
    first=last=values[0];runs=[]
    for i in values[1:]:
        if i!=last+1:runs.append((first,last));first=i
        last=i
    runs.append((first,last));return runs


def digest(key):
    return hashlib.sha256(json.dumps(key,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()


def window(records,anchor):
    # Anchor using every previously exported HD row, not a guessed time/version.
    expected={}
    for a in anchor:
        raw=a['row']
        if not re.fullmatch(r'[0-9]+',raw):raise ValueError('Bad source row in anchor')
        rid=int(raw)
        if rid in expected or a['group']!='HD':raise ValueError('Duplicate or non-HD anchor')
        r=records.get(rid)
        if r is None or r.section_key!=(a['section'],a['prot'],a['sim'],a['systemId'],a['init']) or not r.hd:
            raise ValueError('Anchor does not exactly match the open source row')
        expected[rid]=r
    if not expected or len(id_runs(expected))!=1:raise ValueError('Unexpected anchor ID run')
    start,end=next((x for x in id_runs(records) if x[0]<=min(expected)<=max(expected)<=x[1]),(0,0))
    n=end-start+1
    if not start or n%2 or n<2*len(expected):raise ValueError('Unsupported observed two-window layout')
    split=start+n//2
    previous=[records[i] for i in range(start,split)]
    selected=[records[i] for i in range(split,end+1)]
    if {r.row for r in selected if r.hd}!=set(expected):raise ValueError('Selected window HD rows differ from anchor')
    a=Counter(r.section_key for r in previous if r.hd);b=Counter(r.section_key for r in selected if r.hd)
    if a!=b:raise ValueError('Two-window HD record multisets do not match')
    return previous,selected,(start,split,end)


def groups(rows):
    g=defaultdict(list)
    for r in rows:g[r.key].append(r)
    return g


def check_previous_queue(selected,queue):
    expect={digest(k):{(r.section,str(r.row)) for r in v} for k,v in groups(r for r in selected if r.hd).items()}
    seen={}
    for q in queue:
        k=q['profile_key']; refs=[source_pair(x) for x in q['source_rows'].split('|')]
        if k in seen or len(refs)!=len(set(refs)):raise ValueError('Duplicate prior profile/ref')
        seen[k]=set(refs)
    if expect!=seen:raise ValueError('Prior HD queue does not match reconstructed source keys/refs')


def inventory(records,previous,selected,bounds):
    all_groups=groups(records.values());current=groups(selected)
    old_only=set(all_groups)-set(current)
    out=[]
    for k in sorted(all_groups,key=lambda k:(k not in current,k)):
        refs=current.get(k,all_groups[k]);p,sim,sysid,init=k
        state='ANCHOR_WINDOW' if k in current else 'OLDER_ONLY_PHYSICAL_RECORD'
        if len({r.hd for r in refs})!=1:raise ValueError('Inconsistent catalog scope')
        out.append(dict(profile_key=digest(k),protocol=p,sim=sim,catalog_system_id=sysid,
            sections=' | '.join(sorted({r.section for r in refs})),
            source_rows=' | '.join(f'{r.section} / {r.row}' for r in sorted(refs,key=lambda x:(x.section,x.row))),
            catalog_scope='HD_PREFIX' if refs[0].hd else 'OTHER_CATALOG',catalog_state=state,
            physical_occurrences=len(all_groups[k]),init_family=init.split('_',1)[0],
            init_sha256=hashlib.sha256(init.encode()).hexdigest(),
            clear_rows_state='NO_EXPORT' if k in current else 'OLDER_ONLY_NO_EXPORT',live_profile_verified=False))
    if len({x['profile_key'] for x in out})!=len(out):raise ValueError('Digest collision')
    def dimensions(rows):
        return {'rows':len(rows),'profiles':len(groups(rows)),'protocol_names':len({r.prot for r in rows}),
                'sections':len({r.section for r in rows})}
    summary={'physical_records':len(records),'physical_unique_profiles':len(all_groups),
       'physical_id_runs':len(id_runs(records)),'window_bounds':bounds,
       'previous_window':dimensions(previous),'selected_window':dimensions(selected),
       'selected_hd':dimensions([r for r in selected if r.hd]),
       'selected_other':dimensions([r for r in selected if not r.hd]),
       'older_only_profiles':len(old_only),'older_only_hd':sum(all_groups[k][0].hd for k in old_only),
       'selected_init_families':dict(Counter(r.init.split('_',1)[0] for r in selected)),
       'selected_profiles_without_init':sum(k[3]=='*' for k in current),
       'selected_clear_rows_extracted':0,'physical_page_membership_is_not_logical_catalog':True,'live_authorization':False}
    return out,summary


def match_start(selected,opening,tar,test):
    keys=groups(selected)
    exact,relaxed,peer,literal=set(),set(),set(),set()
    suffix=opening[2:].split('_')[2:]
    for k in keys:
        p,sim,sid,init=k;words=init.split('_')
        if sid==f'{tar:02X}':literal.add(k)
        if init==opening[2:]:exact.add(k)
        if words[0] in ('4B','44'):
            if words[2:]==suffix:relaxed.add(k)
            h=physical_header(words[2:])
            if h and (h['target'],h['tester'])==(f'{tar:02X}',f'{test:02X}'):peer.add(k)
    return {'exact_init_literal_profiles':len(exact),'ignoring_outer_selector_profiles':len(relaxed),
        'serial_target_tester_profiles':len(peer),'literal_system_id_collisions':len(literal),
        'exact_oem_binding_verified':False}


def observations(selected,capture,devices):
    active={};events=[]
    if not 0<capture.stat().st_size<=256*1024*1024:raise ValueError('Capture size limit')
    for dev,tx,rx,cmd,reply in pairs(frames(capture,devices)):
        fam=cmd.split('_')[0]
        if fam in RESET:active.pop(dev,None)
        d=route_data(cmd)
        if not d:continue
        fam,fields,tar,test,body=d
        if fam in SETUP:
            if reply=='*2':active[dev]=(tar,test,cmd)
            continue
        st=active.get(dev)
        if st and st[:2]!=(tar,test):active.pop(dev,None);st=None
        form=clear_form(fam,fields,body)
        if form:
            event={'target':f'{tar:02X}','positive_reply':form!='unclassified' and decimal_reply(reply)==(0x54,)+(255,)*(len(body)-1),'opening_observed':st is not None}
            if st:event.update(match_start(selected,st[2],tar,test))
            events.append(event)
    return events


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--mdb',type=Path,required=True);p.add_argument('--scan-zip',type=Path,required=True)
    p.add_argument('--hd-queue',type=Path,required=True);p.add_argument('--capture-a',type=Path,required=True)
    p.add_argument('--capture-b',type=Path,required=True);p.add_argument('--output',type=Path,required=True)
    a=p.parse_args()
    if not 0<a.mdb.stat().st_size<=MAX_DB:raise ValueError('DB size limit')
    data=a.mdb.read_bytes();records,pages=parse_database(data)
    anchor=read_csv(scan_text(a.scan_zip),('row','sim','init','systemId','prot','section','group'))
    previous,selected,bounds=window(records,anchor)
    check_previous_queue(selected,read_csv(text_file(a.hd_queue),('profile_key','source_rows')))
    out,summary=inventory(records,previous,selected,bounds)
    summary.update(owner_pages=pages,mdb_sha256=hashlib.sha256(data).hexdigest(),
                   actros_a=observations(selected,a.capture_a,{9,14}),actros_b=observations(selected,a.capture_b,{5}))
    with a.output.open('x',encoding='utf-8-sig',newline='') as f:
        w=csv.DictWriter(f,fieldnames=FIELDS,delimiter=';');w.writeheader();w.writerows(out)
    print(json.dumps(summary,ensure_ascii=False,indent=2))


if __name__=='__main__':main()
