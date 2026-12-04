"""Classify previously recorded FTDI USB control setup packets, never execute them."""
from collections import Counter

OUT = {1:"MODEM_LINES",2:"FLOW_CONTROL",3:"UART_BAUD_DIVISOR",4:"UART_FORMAT",
       6:"EVENT_CHARACTER",7:"ERROR_CHARACTER",9:"LATENCY_TIMER",11:"BITMODE"}
IN = {5:"MODEM_STATUS",10:"LATENCY_QUERY",12:"PIN_QUERY",144:"EEPROM_READ"}

def classify(setup):
    if not isinstance(setup,bytes) or len(setup)!=8:
        return "INVALID_SETUP"
    typ, req = setup[:2]
    value = int.from_bytes(setup[2:4],"little")
    length = int.from_bytes(setup[6:8],"little")
    if typ==0x40:
        if req==0 and length==0:
            return {0:"UART_RESET",1:"PURGE_RX",2:"PURGE_TX"}.get(value,"UNKNOWN_RESET")
        if req in OUT:
            return OUT[req] if length==0 else "UNEXPECTED_CONTROL_LENGTH"
        return "UNKNOWN_VENDOR_OUT"
    if typ==0xC0:
        if req in IN:
            return IN[req] if length>0 else "UNEXPECTED_CONTROL_LENGTH"
        return "UNKNOWN_VENDOR_IN"
    return "OTHER_USB_SETUP"

def audit(rows):
    """Rows: (timestamp_ms, setup_bytes, completion_status).
    One independently selected USB device, paired completions supplied by caller.
    """
    if not isinstance(rows,(list,tuple)) or not 1<=len(rows)<=10000:
        raise ValueError("row limit")
    previous=-1
    counts=Counter()
    for row in rows:
        if not isinstance(row,(list,tuple)) or len(row)!=3:
            raise ValueError("row shape")
        now,setup,status=row
        if type(now) is not int or not 0<=now<=10**12 or now<previous:
            raise ValueError("timestamp")
        previous=now
        if status not in ("SUCCESS","FAILED","UNOBSERVED"):
            raise ValueError("completion status")
        category=classify(setup)
        if category=="INVALID_SETUP":
            raise ValueError("setup length")
        counts[(category,status)]+=1
    return {"counts":[dict(category=k[0],completion=k[1],count=v)
                      for k,v in sorted(counts.items())],
            "ftdi_identity_verified":False,"relay_mapping_verified":False,
            "ecu_read_verified":False,"raw_payload_exported":False,"vehicle_io":False}
