# SHACMAN R28 — intelligent chassis module reference expansion

Refs #394/#432. Base e0451d94b2866a569f25322a8bf79d7896fd1479. [Research data](research-data/shacman-chassis-r28-2026-12-07.json).

35 distinct source-scoped code/SPN/FMI associations, 13 component scopes and four original safety-aware diagnostic guidance groups. Page 3: 18 associations; page 4: 17 associations. Eleven rows have explicit caveats (three truncated index descriptions and eight source-specific FMI associations for SPN 523556). No universal FMI reinterpretation, no inferred pinout, pressure or voltage limits.

Sources:
- https://nbru.ru/diagnostika/sistemy/intellektualnyy-modul-shassi/?pg=3
- https://nbru.ru/diagnostika/sistemy/intellektualnyy-modul-shassi/?pg=4

Dealer reference, not an OEM ECU manual. Exact hardware revision, applicability and reuse rights remain unresolved. Separate front, driven and lift-axle valve circuits, interaxle lock, driveline disconnect, feedback, unloading and regeneration valve. Regeneration valve subsystem needs exact pneumatic documentation; do not identify it with DPF regeneration.

Avoid duplicate work: DCM 29 associations, DMS 12, ABS 74 and chassis page 2 (18) already have existing source references in main. These are not new additions. Additional EBS, ECAS, BCM and VCU pages listed in the JSON were inaccessible; no inferred rows substituted. Full-corpus and pending-branch dedup still required.

Readback passed uniqueness, code syntax, SPN/FMI range, guidance references, nonpublication and automatic diagnosis flags. All records publish=false; no live diagnostic command, valve actuation, forced axle movement or runtime wiring change. No measurements authorized on unverified connector. CI, source rights and OEM verification pending; no vehicle acceptance or publication claimed.
