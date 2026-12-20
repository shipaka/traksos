# Mini · independent International ProStar source audit · 2026-12-20

Refs #447 and #432. A distinct public commercial-vehicle source, not a source
of Autocom native commands. No consumer/passenger vehicle activation.

## Source and actual access

The repository
https://github.com/HuanlinFeng/j1939-canbus-detection-system-lstm-models
identifies five raw logs from a 2014 International ProStar, with eight hours
stated for the full collection. Use the raw `candump-*.7z` members only;
the model and experiment archives are not raw vehicle evidence. Do not copy
the dataset into this repository or infer permission to redistribute it.
The two accessible 7z blobs were retrieved by the GitHub file API, their
size and Git object SHA independently verified locally, and a single
ordinary log member extracted with libarchive (declared and actual sizes
match). No model, source executable, or modified experiment was run.

| Source archive | Git blob SHA | Archive bytes | Log bytes | Actual frames |
|---|---|---:|---:|---:|
| candump-2020-02-04_135653.7z | 6df3d203e72c84a73f099d5c45d9049ddd159bcf | 1275024 | 10709955 | 237999 |
| candump-2020-02-18_113204.7z | 8597fb3cb09d09129d2649ea719c5e10f0960cb0 | 3019459 | 22925385 | 509453 |
| candump-2020-02-13_151738.7z | 9edb3cc2ea5d7a9cbedcdd61c841a3720e4e4b3f | 9034666 | unavailable | not reviewed |
| candump-2020-02-17_152015.7z | 2347cf3870cdb5fb298e7075e597aa801912b613 | 7790935 | unavailable | not reviewed |
| candump-2020-02-18_094813.7z | 2aa5bb9c3b9b2425570f4ad7487ee375240d916a | 9488568 | unavailable | not reviewed |

Three larger fetches returned Transport closed; alternate blob fetch of
the third archive could not decode binary as UTF-8. Their diagnostic
content is unknown, not zero. The accessible archive SHA-256 values:
- 3cd0635d347a4e35bcea3ed7790d56d9b51ab4ddc6d613b9fd930671e19f689e
- 0ca826e958e794d54140ce9e04cc3735ea9e9db65d75376964bb4072833bc6c5

Corresponding extracted log SHA-256:
- ddce1cdd271b69abb33840aaef62313cf17d392cd950c4175173b7f66d5c4c98
- 2e0b7f05fcfb07f73c697ea579df5a8c612212776cf07322c70047daf74589e3

## Actual independent audit

747,452 rows processed, no malformed rows or time reversals. The source
notation is timestamp, t + eight hexadecimal identifier digits + data;
no bus label or separately authenticated IDE flag. Both logs contain
exactly five PGNs:

| PGN, hex | First | Last | Total |
|---|---:|---:|---:|
| 00000 | 17518 | 114731 | 132249 |
| 0F002 | 105007 | 184359 | 289366 |
| 0F003 | 52487 | 95963 | 148450 |
| 0F004 | 52486 | 95964 | 148450 |
| 0F005 | 10501 | 18436 | 28937 |

Actual spans 1049.808621 s and 1919.462523 s (not the whole collection).
No DM1/DM2 direct frame, read or clear request, relevant TP announcement
or clear acknowledgment in either reviewed file. This restricted observed
PGN set cannot establish an absent fault, unsupported ECU or absent
diagnostics on the vehicle. It is not a suitable source of verified DTC
read/erase operations for any Mini profile. No new exact OEM commands,
profile bindings, supported models or findings about the other three
archives.

## Reusable offline method

`audit_j1939_recorded_operations.py` independently parses the source
notation and ordinary one-line classical candump text. Maximum one GiB,
128 bytes/line, 100000 clear request observations, rejects malformed
or nonmonotonic input. Reads one input at a time; uses declared channel
only and never merges logs or assumes an implicit bus route. A narrow
directed clear request and documented global acknowledgment form may be
associated within a review window only with exact source/destination peer,
requester field in the ACK, operation PGN, supported control and reserved
field shape. A duplicate target request, overlapping global request, or
intervening observed address claim invalidates correlation. Nonpositive,
late, unmatched ACKs are not success. No global clear result is inferred.
DM1/DM2 frames are counts, not guaranteed targeted replies or parsed DTC
lists; TP announcements are not reconstructed messages. This is a
deliberately limited historical-format observation classifier, not a
complete J1939 implementation. Unknown/gateway-specific address forms may
be missed. Input widths and peer tuples are not ECU identity or route
proof. All verification/activation booleans remain false.
The review window is not a recommended ECU timeout. No traffic is produced.

Public service context:
- https://unece.org/fileadmin/DAM/trans/doc/2006/wp29/WP29-140-06e.pdf
  (historical J1939-73 diagnostic distinction; not a current full standard).
- https://kds-online.de/images/OBD/36020_ECU-Simulator_J1939/36020_ECU-Simulator_J1939_Manual.pdf
  (historical documented ACK layout, explicitly a simulator reference).
- https://grayhill.com/wp-content/uploads/media/3kg2-keypad-modules-j1939_can-user-manual-3kum1980-1_c.pdf
  (independent acknowledgment and request field reference).

Other open commercial-vehicle source leads, **not** acquired here:
https://systemscyber.engr.colostate.edu/research/HeavyVehicleCANData
lists known Kenworth and Freightliner equipment with historical records.
https://etsin.fairdata.fi/dataset/7586f24f-c91b-41df-92af-283524de8b3e/data
lists four large Renault Euro VI archives. Neither catalog description
alone establishes a DTC operation. No automatic registration, purchase,
browser downloads or vehicle activity undertaken.

15 local synthetic unit tests, including wrong operation, responding
address, requester, channel, global/repeated request, address claim,
nonpositive/late reply, missing association, invalid length/time, and
separate TP announcement. Two actual source runs also completed. Reproduce
from tools directory using the local extracted log with
`python audit_j1939_recorded_operations.py <file> --format international`.
