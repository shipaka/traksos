# J1939 engine parameters — 2026-12-03

Added a transport-independent decoder for 18 standard single-frame broadcast parameters and an Android offline CAN import entry from engine parameters. Inputs: one physical bus, manually confirmed SA, timestamp, 29-bit ID, eight data bytes for supported PGNs. Foreign sources and unsupported PGNs ignored; malformed capture rejected atomically; reserved/error/NA raw ranges map to null. No actual Autocom commands or active requests added.

Sources checked:
- https://canboat.github.io/canboat/canboat-j1939.html — PGN layout and scales.
- https://certification.vector.com/mod/page/view.php?id=420 — ET1 field positions.
- https://github.com/AJMyers1991/j1939-and-cvsg-data/blob/main/J1939-CAN/J1939-broadcast.md — CAN ID and core positions; its SPN 102 absolute label conflicts with historical SAE J1939-71 pressure semantics, not adopted.
- https://www.autonerdz.com/yabbfiles/Attachments/j1939-71.pdf — historical December 2003 text, SPN 102 gauge pressure and SPN 157 rail scaling. PDF screenshot retrieval failed; textual excerpts were available. Current SAE J1939DA not independently checked.

Pressure semantics: SPN 94 fuel delivery is not automatically pre/post-filter or HP pump inlet; SPN 1381 absolute inlet pressure is separate; SPNs 95/1382 are differential; SPN 102 gauge is separate from absolute boost. SPN 157 metering rail scale 10/256 bar per raw count. No OEM setpoint/injector balance mapping guessed. Standard signals are not guaranteed on every vehicle. Six regression tests added, not run locally. Physical binding still requires validated CDP+ profile. Depends on #454, whose Android job passed but general server test job failed; do not merge. No APK published.
