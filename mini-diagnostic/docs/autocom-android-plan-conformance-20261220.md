# Android addressed-plan conformance against original Actros recordings

20 December 2026 · #447 / #432 · Offline, no new live commands.

The current Android declarations at main `117dd02fef23e0ab86cffee61c9ce91ca795bc11` were compared against the privately supplied A and B USBPcap captures. The four source blobs were individually verified against GitHub: AddressedFaultRead.kt `a227ddf8bf97ced11f582bd8ce16cb8e71a5d2a4`, AddressedPrecheck.kt `c06f1ab1d8fa95aebc522c1d981d7c37ca097ee5`, Mp3Snapshot.kt `231f58d7dc5e516a2832e522c7476f7396a6c6e4`, CdpActrosMp3RecordedReply.java `04dddea7e7135fb99c649d883a3ca32a65baaa47`.

## Findings

Nine exact same-device sequences match the declared optional preliminary branch and first list request, including the actual opening variants, expected query repeats and positive echo shape, matching preclose acknowledgement, exactly two consecutive nonzero idle statuses, second opening acknowledgement, busy status, and a list conforming to the recorded layout/count/code restrictions. The two recordings provide:

| Profile | Matching first lists | A list TX frame | B list TX frame | Exact subsequent close |
|---|---:|---|---|---|
| MR | 2 | 56072 | 16310 | A immediate, B later (77 intervening logical pairs) |
| BS | 2 | 66418 | 48924 | A later (79), B later (86) |
| GS | 1 | — | 76554 | B later (31) |
| FR | 1 | — | 134220 | B later (9) |
| GM | 2 | 40330 | 145782 | A later (5), B later (79) |
| INS | 1 | — | 69578 | B immediate |

Immediate means next associated logical request/reply pair on the same captured USB device, not next physical packet or no elapsed time. The later exact closure is evidence of the closure envelope in the same scope, not evidence that the shorter Android immediate-close sequence works. Do not copy the intermediate parameter/clear operations into the read-only plan.

Three matching precheck openings received a rejection in A (MR, BS, FR); MR's original capture repeated the rejected query once; MR and BS had an exact confirmed preclose, FR did not. The documented Android rejection path stops at the first rejection and does not continue to the list. A VCI opening acknowledgement alone therefore cannot establish ECU readiness.

## Reproducibility

Run with the four exact source files in one directory and private original captures:

```sh
python tools/autocom_android_plan_conformance.py --capture-a "/private/A.pcap" --capture-b "/private/B.pcap" --source-dir app/src/main/java/ru/traksos/minidiagnostic
```

The report outputs source/capture SHA-256, frame references, counts and closure classifications, not raw commands or private data. Source grammar extraction is deliberately limited to the currently declared six profiles, rejects unexpected mapping/default changes, and checks exact route/close bindings. The list classifier mirrors the recorded Java layout and count/code restrictions in Python, rather than executing the Android/JVM parser or proving its complete control flow. Thirteen offline tests include source drift, profile swaps, missing/extra statuses, cross-device boundaries, repeated echo mismatch, rejection, malformed/zero/duplicate list data, and closure boundaries.

## Remaining acceptance

- Default nonprecheck versus optional precheck execution, identity-only Bluetooth handshake, timing/pacing, disconnect, short closure and real vehicle readiness still need independent physical testing. No USB-to-Bluetooth equivalence claimed here.
- The six active Android profiles are not the nine offline parser profiles. Suspension, FM and EAPU remain outside this declared plan set.
- The parser rejects counts outside the existing observations. Unknown counts/layouts must remain explicit unknowns, rather than a false zero; no acceptance widening here.
- Power/status, echoes and successful open are not an ignition measurement or a full manufacturer ECU identity. No ignition classification or automatic route probing is enabled.
- No new global clear binding: seven observed positive clear events remain isolated from the 2,912 OEM catalog rows; no unverified manufacturer profile is promoted to a live command.
