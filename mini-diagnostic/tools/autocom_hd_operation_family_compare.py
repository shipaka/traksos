#!/usr/bin/env python3
"""Compare independently exported read/erase evidence in exact HD cohorts.

Equal catalogue signature is a research hypothesis, not a shared procedure.
Never pool an absent initialization field. Compare exact exported row/context
fingerprints only; this tool does not generate bytes, commands or authorization.
"""
import argparse
from collections import Counter, defaultdict, deque
from itertools import combinations
import json
from pathlib import Path

from autocom_clear_export_compare import digest, load
from autocom_clear_profile_matrix import read_csv, scan_text, text_file
from autocom_hd_er_intake import hd_index, intake, trailer_index
from autocom_scan_mdb_inventory import digest as profile_digest

OPS=("read","erase")
PRESENT="EXPORTED_ROWS_ONLY"
UNSUPPORTED="EXPLICIT_UNSUPPORTED_IN_EXPORT"
MAX_PAIRS=100000


def metadata(anchors,queue):
    index=hd_index(anchors,queue)
    rows={}
    for r in anchors:
        k=(r["prot"],r["sim"],r["systemId"],r["init"])
        key=profile_digest(k)
        rows[key]={"name":k[0],"signature":k[1:],"sections":{s for s,_ in index[key]}}
    return index,rows


def compare(a,b):
    s,t=a["state"],b["state"]
    if "CONFLICT" in (s,t):
        return "CONFLICT"
    if s==t==PRESENT:
        if a["full_context_sha256"]==b["full_context_sha256"]:
            return "EQUAL_EXPORTED_FULL_CONTEXT"
        if a["body_sha256"]==b["body_sha256"]:
            return "EQUAL_BODY_DIFFERENT_CONTEXT"
        return "DIFFERENT_EXPORTED_BODY"
    if s==t==UNSUPPORTED:
        return "BOTH_EXPLICIT_UNSUPPORTED"
    if {s,t}=={PRESENT,UNSUPPORTED}:
        return "DIFFERENT_EXPORTED_AVAILABILITY"
    return "INSUFFICIENT_EVIDENCE"


def all_pairs(keys):
    return combinations(sorted(keys),2)


def rank(pair,rows):
    a,b=(rows[k] for k in pair)
    # Prefer contrasting source section memberships, then distinct values
    # among the three literal signature fields. Neither is a route identity.
    return (len(a["sections"] & b["sections"]),
            -sum(x!=y for x,y in zip(a["signature"],b["signature"])),
            -len(a["sections"] | b["sections"]),pair)


def minimum_representatives(by_name,by_sig,rows):
    """Minimum distinct profiles for a two-per-multi-cohort exploratory batch.

    A profile can satisfy one name-group slot and one signature-group slot.
    Maximum integral flow maximizes these overlaps; filling remaining slots
    then attains the lower bound. No claim of procedure equivalence.
    """
    left={k:v for k,v in by_name.items() if len(v)>1}
    right={k:v for k,v in by_sig.items() if len(v)>1}
    for axis in (left,right):
        if sum(len(ps)*(len(ps)-1)//2 for ps in axis.values())>MAX_PAIRS:
            raise ValueError("HD peer pair limit")
    l_for={p:k for k,ps in left.items() for p in ps}
    r_for={p:k for k,ps in right.items() for p in ps}
    src=("start",);sink=("end",)
    cap=defaultdict(dict)
    def edge(a,b,n):
        cap[a][b]=n;cap[b][a]=0
    for k in sorted(left):
        edge(src,("L",k),2)
    for k in sorted(right):
        edge(("R",k),sink,2)
    links={}
    for p in sorted(l_for.keys() & r_for.keys()):
        l=("L",l_for[p]);r=("R",r_for[p])
        if r in cap[l]:
            raise ValueError("Duplicate full-key cohort edge")
        edge(l,r,1)
        links[p]=(l,r)
    flow=0
    while True:
        previous={src:None}
        todo=deque([src])
        while todo and sink not in previous:
            a=todo.popleft()
            for b,n in cap[a].items():
                if n>0 and b not in previous:
                    previous[b]=a;todo.append(b)
        if sink not in previous:
            break
        b=sink
        while b!=src:
            a=previous[b];cap[a][b]-=1;cap[b][a]+=1;b=a
        flow+=1
    shared={p for p,(l,r) in links.items() if cap[l][r]==0}
    if len(shared)!=flow:
        raise ValueError("Matching census disagreement")
    def fill(groups):
        out={}
        for g,ps in sorted(groups.items()):
            chosen=ps & shared
            options=[p for p in all_pairs(ps) if chosen<=set(p)]
            if not options:
                raise ValueError("Invalid representative allocation")
            out[g]=min(options,key=lambda p:rank(p,rows))
        return out
    a,b=fill(left),fill(right)
    all_selected={p for pair in list(a.values())+list(b.values()) for p in pair}
    minimum=2*(len(left)+len(right))-flow
    if len(all_selected)!=minimum:
        raise ValueError("Representative lower bound not attained")
    return a,b,flow,minimum


def cohort(groups,rows,details,include_details,reps):
    counts={op:Counter() for op in OPS}
    selected=[]
    all_seen=set()
    grouped=[]
    for group,keys in sorted(groups.items()):
        if len(keys)<2:
            continue
        n=len(keys)*(len(keys)-1)//2
        if n>MAX_PAIRS-len(all_seen):
            raise ValueError("HD peer pair limit")
        pairs=list(all_pairs(keys))
        all_seen.update(pairs)
        representative=reps[group]
        selected.append(representative)
        local={op:Counter() for op in OPS}
        for a,b in pairs:
            for op in OPS:
                state=compare(details[a][op],details[b][op])
                local[op][state]+=1;counts[op][state]+=1
        if include_details:
            grouped.append({"group_sha256":digest(group),"profile_count":len(keys),
                            "profile_keys":sorted(keys),
                            "representative_pair":list(representative),
                            "representative_disjoint_sections":
                                not bool(rows[representative[0]]["sections"] &
                                         rows[representative[1]]["sections"]),
                            "pair_states":{op:dict(local[op]) for op in OPS}})
    result={"all_groups":len(groups),"multi_profile_groups":len(selected),
            "profiles_in_multi_groups":sum(len(v) for v in groups.values() if len(v)>1),
            "group_size_histogram":dict(sorted(Counter(map(len,groups.values())).items())),
            "all_distinct_pairs":len(all_seen),"representative_pairs":len(selected),
            "representative_unique_profiles":len({k for p in selected for k in p}),
            "representative_disjoint_section_pairs":sum(
                not bool(rows[a]["sections"] & rows[b]["sections"]) for a,b in selected),
            "operation_pair_states":{op:dict(sorted(c.items())) for op,c in counts.items()}}
    if include_details:
        result["groups"]=grouped
    return result,all_seen,set(selected)


def compare_trailers(items,include_details):
    counts={op:Counter() for op in OPS}
    modules=[]
    pairs=0
    for m in items:
        variants=m["observed_exact_variants"]
        n=len(variants)*(len(variants)-1)//2
        if n>MAX_PAIRS-pairs:
            raise ValueError("Trailer peer pair limit")
        pairs+=n
        local={op:Counter() for op in OPS}
        for a,b in combinations(variants,2):
            for op in OPS:
                state=compare(a[op],b[op]);local[op][state]+=1;counts[op][state]+=1
        if include_details:
            modules.append({"module_id":m["module_id"],
                            "variant_count":len(variants),"pair_count":n,
                            "operation_pair_states":{op:dict(c) for op,c in local.items()}})
    result={"reference_modules":len(items),
            "modules_with_at_least_two_declared_variants":sum(
                len(m["observed_exact_variants"])>=2 for m in items),
            "within_module_pairs":pairs,
            "operation_pair_states":{op:dict(sorted(c.items())) for op,c in counts.items()}}
    if include_details:
        result["modules"]=modules
    return result


def report(anchors,queue,trailers,exports,include_details=False):
    index,rows=metadata(anchors,queue)
    evid=intake(index,trailers,exports)
    states={v["profile_key"]:v for v in evid["hd_details"]}
    by_name=defaultdict(set)
    by_sig=defaultdict(set)
    omitted=0
    for k,r in rows.items():
        by_name[(r["name"],)].add(k)
        # Absence is not a shared initialization signature.
        if r["signature"][2] in ("","*"):
            omitted+=1
        else:
            by_sig[r["signature"]].add(k)
    name_reps,sig_reps,shared_slots,minimum=minimum_representatives(by_name,by_sig,rows)
    a,ap,ar=cohort(by_name,rows,states,include_details,name_reps)
    b,bp,br=cohort(by_sig,rows,states,include_details,sig_reps)
    all_peers=ap|bp
    rep=ar|br
    all_profiles={k for p in all_peers for k in p}
    rep_profiles={k for p in rep for k in p}
    result={"hd_profiles":len(index),"hd_source_rows":sum(map(len,index.values())),
            "hd_missing_init":omitted,"hd_nonplaceholder_init":len(index)-omitted,
            "distinct_nonplaceholder_init_texts":len({r["signature"][2] for r in rows.values()
                                                     if r["signature"][2] not in ("","*")}),
            "same_name_distinct_full_key":a,"same_signature_distinct_name":b,
            "all_unique_comparison_pairs":len(all_peers),
            "all_unique_peer_profiles":len(all_profiles),
            "representative_unique_pairs":len(rep),
            "representative_unique_profiles":len(rep_profiles),
            "representative_max_shared_slots":shared_slots,
            "representative_minimum_distinct_profiles":minimum,
            "profiles_outside_representative_batch":len(index)-len(rep_profiles),
            "profiles_without_any_peer_in_cohorts":len(index)-len(all_profiles),
            "hd_operation_states":evid["hd_states"],
            "trailer_variants":compare_trailers(evid["trailer_details"],include_details),
            "trailer_exact_variants_in_exports":evid["trailer_exact_variants"],
            "declared_export_sources":evid["declared_export_sources"],
            "same_rows_are_not_interchangeability":True,
            "exact_live_profiles_added":0,"live_authorization":False}
    if include_details:
        result["representative_worklist"]=sorted(rep)
        result["remaining_full_keys"]=sorted(set(index)-rep_profiles)
    return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for name in ("scan-zip","hd-queue","trailer-matrix"):
        parser.add_argument("--"+name,type=Path,required=True)
    parser.add_argument("--export",type=Path,action="append",default=[])
    parser.add_argument("--private-details",action="store_true")
    args=parser.parse_args()
    if len(args.export)>20:
        raise ValueError("Export count limit")
    anchors=read_csv(scan_text(args.scan_zip),("group","section","row","prot","sim","systemId","init"))
    queue=read_csv(text_file(args.hd_queue),("profile_key","protocol","sim","catalog_system_id",
                                             "sections","source_rows","clear_rows_state","live_profile_verified"))
    result=report(anchors,queue,trailer_index(args.trailer_matrix),[load(p) for p in args.export],
                  args.private_details)
    print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
