# Shared offline CAN evidence pipeline

Implemented: one bounded normalized capture parser and a shared receive-only observer for existing BAM and directed RTS/CTS/EOMA DM1/DM2 decoding. Controller inventory now includes directed diagnostic reports and incomplete transfers instead of ignoring them. Both consumers reject malformed captures identically. Regression tests cover complete directed reports, missing EOMA, capture limits, invalid IDs and ordering, equal timestamps and normalization.

No new vehicle traffic, inferred ECU identity, OEM DTC meanings, or firmware changes. Existing 16 KiB / 512-frame limits remain. Native binary Autocom formats are not implied. CI and field validation pending.
