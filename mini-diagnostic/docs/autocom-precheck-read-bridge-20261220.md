# Autocom MP3: exact preliminary selection → first list

Related #447, #432, #2077, #2079. Offline source audit of the two supplied
USBPcap captures. The previous first-list audit confirmed nine recorded
read profiles; this one connects consecutive independent selection
and list scopes, and counts failed prechecks rather than treating an
adapter opening acknowledgement as ECU availability.

## Results across all observed openings

28 observed openings, all with the positive adapter marker. Three
short identity-only windows returned rejection rather than a valid
echo (A: openings 20468 MR, 24734 BS, 31772 FR); only first two
have a matched subsequent close in the capture. In particular no
closing pair for device 9 FR can be borrowed from device 14.

11 exact short prechecks have valid identity-shaped echo(s), matching
positive closure, then exactly two idle status responses (without
another command on that device), followed by an acknowledged opening
of the same target/tester. In each following scope, the first list
matches the independent exact MP3 profile and observed response
layout/count. MR has two equal identity request/reply copies per
observed short precheck; others one. This is echo/shape evidence, not
decoded part number or proof of a physical ECU identity.
The two EAPU first lists have no such preceding short precheck.

| Recording | Profile | Precheck open TX | Precheck close TX | Idle TX / TX | Next opening TX | Exact opening equality |
|---|---|---:|---:|---:|---:|---|
| A | GM | 38570 | 39362 | 39408 / 39714 | 39730 | same |
| A | MR | 54104 | 54882 | 54988 / 55152 | 55180 | same |
| A | BS | 64712 | 65412 | 65460 / 65552 | 65570 | changed |
| B | MR | 14274 | 15404 | 15492 / 15632 | 15650 | same |
| B | BS | 47540 | 48232 | 48278 / 48372 | 48390 | changed |
| B | INS | 68364 | 68972 | 69018 / 69066 | 69084 | same |
| B | GS | 74614 | 75734 | 75784 / 75948 | 75968 | same |
| B | SUSPENSION | 88074 | 88698 | 88750 / 88890 | 88904 | changed |
| B | FM | 117901 | 118516 | 118570 / 118670 | 118690 | same |
| B | FR | 132546 | 133444 | 133504 / 133668 | 133686 | changed |
| B | GM | 144042 | 144872 | 144926 / 145272 | 145290 | same |

Thus 7/11 transitions retain the exact full opening TX and 4/11
change it (BS twice, suspension and FR). A single address, common
initialization family or identical positive opening result does not
determine the list opening. The existing six selected profiles have
nine documented chains; the other two are suspension and FM, whose
**additional address requests before the first list remain separate**.
No access values or security procedures are extracted or replicated.

## Metadata and timing correlation

15 openings have the exact observed 11-pair metadata suffix
(two idle status replies, the identity/firmware queries with repeated
serial equality and the observed OBD/eOBD/WoW versions). All 11
linked successful prechecks and all 3 rejected short prechecks
have this suffix; the fifteenth belongs to the first EAPU list
scope. Neither metadata nor an opening ACK guarantees that the
selected block will respond. The actual serial value is not exported.
This is no recommendation to send additional firmware/metadata
queries on Bluetooth; the user's USB evidence cannot establish their
necessity, sufficiency or compatibility with other adapters.

| Interval in the 11 linked transitions | Range, ms |
|---|---:|
| Previous close reply completion → first idle status command completion | 9.432–23.129 |
| First idle reply completion → second idle command completion | 299.192–2656.324 |
| Second idle reply completion → next opening command completion | 22.589–36.976 |

Timestamps refer to logical line completion as in the previous audit,
not measurements of physical ignition or relay state. In particular
the idle interval is variable; do not fix a universal ignition delay
or shorten safe driver timeouts based on these data. Two idle replies
are evidence of an observed adapter transition, not physical key status.

No separate precheck before the two EAPU list scopes; those have
unassociated failures later, preventing continuity of closure proof.
The final EAPU scope begins with an identity-shaped echo but contains
other operations and is not a short-precheck-to-list chain. No new
live profile is authorized. The 2912 OEM full catalog keys remain
unbound, and no new erase procedure, Android transport or APK
change is made.

## Reproduce

```sh
python tools/autocom_precheck_read_bridge_audit.py --capture-a /private/actros.pcap --capture-b /private/b.pcap --profile-source app/src/main/java/ru/traksos/minidiagnostic/CdpActrosMp3RecordedReply.java
cd tools && python -m unittest test_autocom_precheck_read_bridge_audit
```

The analyzer binds per-device frame chronology, strict known identity
echo layout, equal copies, matching acknowledgement of closing,
exactly two idle responses and same target/tester on next opening.
An orphan, changed peer, invalid status, other intervening command or
unconfirmed closing prevents promotion. An unknown first list cannot
be replaced by a later known one. Output includes source SHA-256,
opening digests and frame references, no raw request/reply or
identity payload. No hardware connection. 17 synthetic tests;
full local offline tools suite 600 passed (including locally present
previous #2079). Actual source counts reproduced separately.
