# J1708/J1587: additional offline read and count-clear evidence

Scope: trucks/trailers only. This is a standards/OEM reference and offline
decoder extension, **not an Autocom profile extraction or live transport**.

## Sources and interpretation

- SAE J1587 publisher, January 2013 edition description:
  https://saemobilus.sae.org/standards/j1587_201301-electronic-data-interchange-microcomputer-systems-heavy-duty-vehicle-applications
  (scope only; full 2013 text not inspected).
- Historical February 2002 revision, Appendix A, A.0, A.128, A.192,
  A.194–196:
  https://cdn.hackaday.io/files/18651797964384/SAE%20J1587%20%282002%20Standard%29.pdf
  (historical public copy, not a claim about all subsequent editions).
- Detroit Diesel, DDEC VI Application and Installation, 7SA827 0703,
  chapter 6, pp. 6-16–6-20:
  https://www.wanderlodgeownersgroup.com/downloads/PT-42%20Files/Series%2060/ch6.pdf
  corroborates the message layouts and the distinction between code list
  and occurrence-count clearance. Its J1587 communication chapter is not
  proof of a native DDEC VI diagnostic route through every vehicle connector.
- Eaton UltraShift PLUS installation guide TRIG1110, printed p. 64:
  https://www.eatoncummins.com/content/dam/eaton-cummins/products/ultrashiftplus/ultrashift-plus-installation-guide-TRIG1110-en-us.pdf
  lists 194, 192, 195 and 196 for this transmission family. PID 194
  can also be unsolicited, hence pairing a broadcast request with a table
  does not establish causality.

## Accepted evidence

| Operation | Evidence | Interpretation |
|---|---|---|
| Table read | PID 0 or 128 requesting 194; matching complete standalone 194 or ordered multi-section 192/194 | Table from the responding MID only; addressed request additionally requires matching MID |
| Single count clearance | PID 195 action 1 and matching standalone PID 196 | Acknowledgement of one standard code's occurrence-count clearance |
| All clearable counts | PID 195 action 2 and matching standalone PID 196 | Acknowledgement scoped to one MID, not a claim of empty DTC memory |

The offline pairing API requires an externally associated request/reply set
from one known bus, with all message boundaries and checksums already present.
It neither transmits nor infers timing, causality or physical ECU identity.
Unexpected actions, expanded single-code clear, extra replies, mismatched
MID/code/action and invalid frames are not accepted as count-clear evidence.

The PID 192 parser accepts one ordered transfer of 2–16 individually checked
normal J1708 frames, containing only sections of PID 194. The first section
declares total payload length (18–239); section indexes and last index must
agree, per-frame sizes/counts must agree, and the final total must match.
No synthetic frame/checksum is constructed. Unresolved extended identifiers
retain their original bytes. 40-byte special messages, other sectioned PIDs,
mixed parameters, acquisition, interleaved streams and session association
are outside scope. An incomplete list cannot be displayed as zero codes.

In the offline J1587 viewer, start a separate transfer with `PID192:` and
put each delimited HEX frame on its own line. The (trimmed) capture is
retained as text rather than a synthetic HEX reply. Normal single-frame
imports remain supported. Count-clear correlation is an offline evidence
API, not an operator erase action.

## Coverage and validation

The current 855-profile index has no literal Eaton/UltraShift/Detroit/DDEC/
J1587/J1708 name match; this is a search result, not a claim of incompatibility.
There is no new exact profile binding, native Autocom request sequence,
BT transport configuration, J1708 bus/pin mapping or observed vehicle
clearance here. Existing Actros observations do not establish this J1587
route. Keep all existing transmission/clearance authorization gates unchanged.

Tests use synthetic records across all 222 supported payload lengths
(18 through 239), ordering, completeness, checksums, MID and byte count,
malformed code rejection, offline import, and acknowledgement matching.
These are protocol fixtures, not additional recordings of physical vehicles.
