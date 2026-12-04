"""Offline comparison of predeclared parameter formulas with paired reference readings.
No formula fitting, transmission, vehicle identification or live profile authorization.
"""
from dataclasses import dataclass
from fractions import Fraction
import re
from autocom_parameter_observation import parse_parameter_reply


@dataclass(frozen=True)
class Formula:
    offset: int
    width: int
    order: str
    signed: bool
    scale: str
    bias: str
    invalid: tuple = ()


def number(value):
    if not isinstance(value, str) or not re.fullmatch(r"-?[0-9]{1,12}(?:\.[0-9]{1,9}|/[0-9]{1,9})?", value):
        raise ValueError("number syntax")
    return Fraction(value)


def compare(sessions, formulas, *, index, index_base, byte_base, payload_length,
            unit, reference_unit, tolerance, max_gap_ms, associated=False):
    """Two or more caller-associated, separately bounded sessions.

    Each sample is (VCI timestamp ms, reference timestamp ms, full CR-terminated
    *97 reply, reference value as exact decimal/rational text). Times within
    a session must share a clock. Candidate formulas must be specified in advance.
    """
    def result(state, **extra):
        return dict(state=state, **extra, physical_identity_verified=False,
                    independence_verified=False, scaling_verified=False,
                    live_read_allowed=False, raw_payload_exported=False)
    if associated is not True:
        return result("UNASSOCIATED")
    if not isinstance(unit,str) or not 1<=len(unit)<=24 or unit!=reference_unit:
        return result("UNIT_MISMATCH")
    if (type(index) is not int or not 0<=index<=255 or index_base not in (10,16)
        or byte_base not in (10,16) or type(payload_length) is not int or not 1<=payload_length<=256
        or type(max_gap_ms) is not int or not 0<=max_gap_ms<=10000):
        return result("INVALID_POLICY")
    try:
        tol=number(tolerance)
        if tol<=0:
            raise ValueError()
        if not isinstance(formulas,(list,tuple)) or not 1<=len(formulas)<=32:
            raise ValueError()
        prepared=[]
        for f in formulas:
            if (not isinstance(f,Formula) or type(f.offset) is not int or type(f.width) is not int
                or f.width not in (1,2,3,4) or not 0<=f.offset<=payload_length-f.width
                or f.order not in ("big","little") or type(f.signed) is not bool
                or not isinstance(f.invalid,tuple) or len(f.invalid)>32
                or any(type(v) is not int or not 0<=v<2**(8*f.width) for v in f.invalid)):
                raise ValueError()
            scale,bias=number(f.scale),number(f.bias)
            if not scale:
                raise ValueError()
            prepared.append((f,scale,bias))
    except (ValueError,ZeroDivisionError):
        return result("INVALID_FORMULA_OR_TOLERANCE")
    if not isinstance(sessions,(list,tuple)) or not 2<=len(sessions)<=8:
        return result("SESSION_COUNT")
    normalized=[]
    for session in sessions:
        if not isinstance(session,(list,tuple)) or not 4<=len(session)<=512:
            return result("SAMPLE_COUNT")
        rows=[]
        prev=(-1,-1)
        for sample in session:
            if not isinstance(sample,(list,tuple)) or len(sample)!=4:
                return result("INVALID_SAMPLE")
            at,ref_at,frame,value=sample
            if (type(at) is not int or type(ref_at) is not int or not 0<=at<=10**12
                or not 0<=ref_at<=10**12 or at<=prev[0] or ref_at<=prev[1]
                or abs(at-ref_at)>max_gap_ms):
                return result("TIME_OR_ALIGNMENT")
            prev=(at,ref_at)
            obs=parse_parameter_reply(frame,index,index_base,byte_base)
            if obs.status!="OBSERVED_UNVERIFIED_PAYLOAD" or len(obs.payload)!=payload_length:
                return result("REPLY_INDEX_OR_LENGTH")
            try:
                ref=number(value)
            except (ValueError,ZeroDivisionError):
                return result("INVALID_REFERENCE")
            rows.append((obs.payload,ref))
        if rows in normalized:
            return result("DUPLICATE_OBSERVATIONS")
        normalized.append(rows)
    reports=[]
    for i,(f,scale,bias) in enumerate(prepared):
        status="MATCHING_CANDIDATE"
        outliers=0
        for rows in normalized:
            raw=[int.from_bytes(p[f.offset:f.offset+f.width],f.order) for p,_ in rows]
            refs=[v for _,v in rows]
            if any(v in f.invalid for v in raw):
                status="INVALID_RAW_PRESENT"
                break
            if len(set(raw))<3 or len(set(refs))<3 or max(refs)-min(refs)<=2*tol:
                status="INSUFFICIENT_VARIATION"
                break
            signed=[v-2**(8*f.width) if f.signed and v>=2**(8*f.width-1) else v for v in raw]
            outliers+=sum(abs(v*scale+bias-r)>tol for v,r in zip(signed,refs))
        if status=="MATCHING_CANDIDATE" and outliers:
            status="REFERENCE_MISMATCH"
        reports.append(dict(candidate=i+1,state=status,outliers_before_stop=outliers))
    matches=sum(r["state"]=="MATCHING_CANDIDATE" for r in reports)
    return result("CANDIDATE_COMPARISON", sessions=len(normalized),
                  samples=sum(map(len,normalized)), matching_candidates=matches,
                  ambiguous=matches>1, candidates=reports)
