# Android interaction acceptance

Scope: offline and demo screens only. These are acceptance scenarios, not a record of passed physical-device tests.

| Scenario | Expected |
|---|---|
| Open truck offline import, then specific ECU reference | Child reference appears above parent, Back returns to unchanged import |
| Open route review, then research journal or private report | Child receives taps and Back; parent input remains intact |
| Confirm batch save or removal in research journal | Confirmation is above parent; Cancel does not change records |
| Research journal with 128 hints | All displayed hints remain reachable by paging; batch save retains full validated scope |
| Research sync settings | Collapsed by default; server consent and key required exactly as before |
| Failed local truck observation save | Error shown; retry available without changing imported data |
| Successful observation save | Duplicate save disabled for this result |
| Clear local history | Confirmation required; message independent of current observation save state |
| Downloaded database lookup | Fullscreen; inputs and Back disabled during lookup; editing clears stale results |
| Lookup fails or returns zero matches | Distinguishable error and no-match messages |
| 320 dp, large font, landscape, gesture/three-button navigation | No obscured primary actions or confirmation controls |

Run Android CI first, then repeat these checks on a physical Android device. Do not equate imported observations or a connected VCI with a verified live ECU session.
