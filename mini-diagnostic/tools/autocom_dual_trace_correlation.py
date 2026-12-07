"""Offline correlation of already isolated CDP/KWP application transactions.

No capture acquisition, clock inference, vehicle I/O, route discovery or replay.
Use a common timebase supplied by the operator; host timestamps include
transport delay. Exact equality and unique timing are evidence candidates only.
"""
from autocom_kwp_bus_comparison import compare_kwp

LIMIT = 512
MAX_TIME = 10**12

def correlate(host, bus, *, max_delay_ms, same_capture=False, aligned_clock=False):
    """Host rows: (tx_ms, rx_ms, CR-stripped request, CR-stripped reply).
    Bus rows: (tx_ms, rx_ms, request PDU bytes, reply PDU bytes).
    Both lists must describe one externally isolated route and ECU/session.
    """
    def result(state, **extra):
        return dict(state=state, **extra, ecu_read_verified=False,
                    no_faults_verified=False, route_verified=False,
                    vehicle_io=False, raw_payload_exported=False)

    if same_capture is not True or aligned_clock is not True:
        return result("CAPTURE_OR_CLOCK_UNCONFIRMED")
    if type(max_delay_ms) is not int or not 1 <= max_delay_ms <= 10000:
        return result("INVALID_DELAY")
    for rows, value_type in ((host, str), (bus, bytes)):
        if not isinstance(rows, (tuple,list)) or not 1 <= len(rows) <= LIMIT:
            return result("ROW_LIMIT")
        previous_end = -1
        for row in rows:
            if not isinstance(row,(tuple,list)) or len(row)!=4:
                return result("INVALID_ROW")
            tx,rx,q,a=row
            if (type(tx) is not int or type(rx) is not int or
                not 0 <= tx <= rx <= MAX_TIME or tx < previous_end):
                return result("TIME_ORDER_OR_OVERLAP")
            if not all(isinstance(v,value_type) and 1 <= len(v) <= 4096 for v in (q,a)):
                return result("INVALID_PAYLOAD")
            previous_end=rx
    candidates=[[] for _ in host]
    owners=[0]*len(bus)
    timed=[0]*len(host)
    for i,(ht,hr,hq,ha) in enumerate(host):
        for j,(bt,br,bq,ba) in enumerate(bus):
            if not (0 <= bt-ht <= max_delay_ms and 0 <= hr-br <= max_delay_ms and bt<=br):
                continue
            timed[i]+=1
            cmp=compare_kwp(hq,ha,bq,ba)
            if cmp["state"] in ("MATCHED_ZERO_CANDIDATE","MATCHED_NONZERO_CANDIDATE",
                                 "MATCHED_PENDING_CANDIDATE","MATCHED_NEGATIVE_CANDIDATE"):
                candidates[i].append((j,cmp["state"]))
                owners[j]+=1
    matches=[]
    for i,options in enumerate(candidates):
        if len(options)==1 and owners[options[0][0]]==1:
            j,state=options[0]
            matches.append(dict(host_ordinal=i+1,bus_ordinal=j+1,state=state))
        elif options:
            matches.append(dict(host_ordinal=i+1,state="AMBIGUOUS_ASSOCIATION"))
        else:
            matches.append(dict(host_ordinal=i+1,state="NO_EXACT_MATCH" if timed[i] else "NO_TIMED_BUS_TRANSACTION"))
    return result("REVIEWED",host_transactions=len(host),bus_transactions=len(bus),
                  exact_unique=sum("bus_ordinal" in row for row in matches),findings=matches)
