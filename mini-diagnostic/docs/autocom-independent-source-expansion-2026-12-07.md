# Independent Autocom research expansion — 2026-12-07

Search expanded using English, Russian, Polish, German and Bulgarian-related terms (Autocom/CDP+/DS150E host protocol, serial commands, USB/BT sniff, K-Line, relay terminal, hardware, academic work and patents). Not a thousand verified websites; search indexing is incomplete.

## Independent experimental evidence (new)
muki01 / OBD2_K-line_Reader issue 30, September–October 2025, Honda CR-V 2003. Full issue and 64 comments retrieved through GitHub API:
- https://github.com/muki01/OBD2_K-line_Reader/issues/30#issuecomment-3315929570 — author describes engine and ABS on K-Line and proprietary activation frames.
- https://github.com/muki01/OBD2_K-line_Reader/issues/30#issuecomment-3323248122 — reported 10400 baud and measured wake pattern. This is a vehicle-side observation, not a CDP host ASCII command.
- https://github.com/muki01/OBD2_K-line_Reader/issues/30#issuecomment-3325719443 — echo removal reportedly consumed actual early ECU bytes.
- https://github.com/muki01/OBD2_K-line_Reader/issues/30#issuecomment-3341465493 — engine reply reportedly accepted by Delphi; periodic request suspected to maintain connection. ABS reply remained unresolved.
- https://github.com/muki01/OBD2_K-line_Reader/issues/30#issuecomment-3349206663 — author reports length field and checksum hypothesis; extra trailing bytes remain unexplained. Example 00 03 FD fits the hypothesis.
- https://github.com/muki01/OBD2_K-line_Reader/issues/30#issuecomment-3351918730 — reports DTC and parameter group observations and emulator comparison. Do not copy their test program or clearing operation.
- https://github.com/muki01/OBD2_K-line_Reader/issues/30#issuecomment-3359966710 — author explicitly identifies DS150E and ESP32/oscilloscope observation method.

The publicly described experiment is independent of smooker/obd and supports a method for acquiring vehicle-side evidence. It does NOT give the host-to-CDP commands selecting K-Line, a validated truck profile, or verified ABS communication. Firmware version unspecified. Do not generalize Honda framing to ISO9141/KWP or trucks. No attachments or binaries downloaded.

## Additional leads and limitations
- https://carmasters.org/topic/1095-ремонт-и-восстановление-autocom/page/105/ — indexed repair discussion contains a second-hand assertion of a terminal relay test opcode. Page fetch failed; no trace or exact revision verified. Not adopted as command.
- https://www.elektroda.pl/rtvforum/topic2793859-600.html and https://www.elektroda.pl/rtvforum/topic2793859-900.html — long Polish discussion on failures with specific cars/trucks and board variants, K/L drivers and relay defects. Hardware troubleshooting evidence, not opcode map; no soldering prescription.
- https://otomotiv-forum.com/threads/dorabotka-odnoplatnika-iz-kitaya-autocom-cdp-delphi-ds150e-instruktsiya.14609/ — owner reports Valdai Cummins engine communication; trailer interface difficulty also reported. Neither observation includes host frames.
- https://www.diva-portal.org/smash/get/diva2%3A214956/FULLTEXT01.pdf — indexed academic project performed at Autocom Diagnostic Partner AB, circa 2005, mentions protocol analysis and reverse engineering. Full PDF inaccessible; no thesis-derived opcode or conclusion adopted.
- https://motorcarsoft.com/viewtopic.php?f=214&t=27375 — previously identified Autocow Rust/Android/Linux alternative, claimed FW3201; full page inaccessible, no public driver source or truck capture acquired.
- https://www.elektroda.pl/rtvforum/topic3807002.html — additional relay board variants described, no universal route mapping.
- https://github.com/smooker/obd/blob/main/README.md — known host protocol research; same author and repo, not counted as independent evidence.
- Patent search yielded generic automotive multiplexer designs, not proof of Autocom command semantics. Discard irrelevant Cisco CDP and generic ELM/J2534 hits.

## Code
CdpKlineBusEvidence: offline exact length/checksum shape and explicitly expected echo-prefix separation, preserving remainder including unexplained bytes. Three test methods. Not wired to live I/O, not generic framing or authorization. Need full independent host+bus recording with PCB, firmware, cable, ECU and protocol. CI pending. No new live commands.
