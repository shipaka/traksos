# Protocol.dll: supplied source and HD resource coverage (2026-12-20)

Scope: trucks/tractors and trailers; no passenger profiles or live TX. #447, #432.
Independent offline metadata and standard container inventory, not a decoded procedure export.

## Actual source results

- Protocol.dll: 64,986,624 bytes, SHA-256 `30ba616931600dbb5181cbf53f900a27e779b0133f7653d79793bc1c2ef04e0b`; assembly Protocol 2.20.2.26496. 94 types, 524 methods, 161 fields.
- Direct metadata declaration: CommonSoftware.Common.Protocol.ProtocolProvider2 implements CommonSoftware.Core.Contracts.IProtocolProvider. The visible ordinary bodies of GetOBDProtocolData, GetBlinkProtocolData, GetProtocolDataFromZip, GetAllFileNamesFromZip and GetProtocolContainerInfoFromZipFile return null. No claim about runtime behavior.
- Protocol.Resource1.resources: 59,322,900 bytes, standard ResourceReader v2, two built-in byte arrays, no custom object deserialization.
- Both arrays are ordinary ZIP containers. Every member was read through the standard ZIP reader with size/CRC validation. None had ZIP encryption flags; this does not establish that inner data is readable.

| Standard archive | Members | Expanded bytes | Strict plain text | E/R marker members | Exact HD profile name leads |
|---|---:|---:|---:|---:|---:|
| OBD | 20,392 | 42,995,280 | 0 | 0 | 0 |
| DTC | 7,121 | 11,818,928 | 0 | 0 | 0 |
| Total | 27,513 | 54,814,208 | 0 | 0 | 0 |

All names were hexadecimal, all member sizes multiples of 16. One OBD member had a coincidental two-byte gzip signature but failed standard gzip validation; the remainder had no recognized signatures. No direct match for the 627 distinct HD protocol names in exact member names, bounded ASCII/UTF-16LE payload names, or unpadded direct CRC32 name comparison. The latter is a naming hypothesis only; absence of matches is not proof of no relationship. The 855 HD source keys were validated against the exact anchor and queue before the scan.

Two separate top-level standard gzip resources expanded to length-prefixed PE images (2,401,708 and 3,223,980 bytes including prefix). No execution or interpretation of those images. A fourth, opaque resource was left untouched.
Main.exe.config (13,418 bytes, SHA-256 `8489ee6368d5a5ff32b133f4887aae3eea09da209056ea919b31629abb2a40c1`) supplies config section and binding assembly names only; no procedure evidence. sqlceoledb35.dll (169,328 bytes, SHA-256 `227f1ade7cc250f00b9327753e1d8ae6247f921b001b27e61226ce86b4b5f096`) is PE32 native without CLR directory; no procedure evidence.

## Reproduce locally with private supplied files

```sh
python tools/autocom_protocol_resource_catalog.py \
 --module /private/Protocol.dll \
 --scan-zip /private/Mini-HD-Select.zip \
 --hd-queue /private/Mini-HD-clear-profile-queue.csv \
 --config /private/Main.exe.config \
 --sqlce /private/sqlceoledb35.dll
```

The scanner emits aggregate facts; no vendor payloads, configuration values or commands are published.
16 synthetic tests cover resource bounds, custom/duplicate entries, ZIP traversal and duplicates, strict text classification, false gzip signatures, config value exclusion and DTD rejection.

## Status / next evidence

New verified read procedures: 0. New verified erase procedures: 0. Trailer additions: 0. Do not mark the 855 profiles as readable/erasable on this basis and do not infer common commands from names or shared sizes. The provider and storage location are now established; ordinary readable source records are still missing. Use authorized readable selected-procedure exports or observed read/erase reference traces and the independent HD/trailer intake merged in #2088. Preserve exact profile/route/conditions and independently verified operation outcome.
