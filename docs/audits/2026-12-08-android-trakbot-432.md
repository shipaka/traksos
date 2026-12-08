# #432 — Android / TrakBot audit batch, 2026-12-08

Source: journal #432 comments 7528134880, 7529168976. Claim 7529240241. No production deployment or signed release is included.

| ID | Change in this branch | Verification required |
|---|---|---|
| BOT-01 | Explicit consultation handoff of the preceding question, scoped to actor and tab; no automatic vehicle selection or submission | Test actual consultation form and account switch |
| BOT-02 | After a failed transport, a newly observed matching question/answer clears the draft; unconfirmed retry requires user confirmation | Browser regression; not server-side idempotency, another tab can submit identical text |
| BOT-03 | Normalize Cyrillic lookalikes and spaced generic DTC | Server tests |
| BOT-04 | Explicitly label unparsed suffix; no assertion of subtype coverage | Server tests |
| BOT-05 | Report codes beyond the first five | Server tests |
| BOT-06 | Optional account-scoped tab-local vehicle context, auth-boundary cleanup | Browser reload/account-switch tests |
| AND-01 | Native Back dispatches cancelable photo close event; restores thumbnail focus | Android device / browser event test |
| AND-02 | Missing system credential offers security settings while keeping lock cover | Android 7–10, restore PIN then unlock |
| AND-03 | Startup watchdog waits for rendered app content, not static HTML only | Android launch and intentional JS failure |
| AND-04 | Failed external handler offers copy for phone/web URLs; never direct call | Android without handler / device policy |
| AND-05 | Permission, app and incoming-call channel status; settings shortcut | Android 13+ denial, channel toggle, return from settings |
| AND-06 | Renderer termination displays native recovery dialog and restores trusted route on explicit reopen | Android 8+ renderer crash; no automatic write replay; unsaved drafts not guaranteed |

Do not treat this implementation as device acceptance. CI, manual Android scenarios and review of any simultaneous changes are required before closing audit findings. For BOT-02 robust request-level server idempotency is still a follow-up; current detection is a UI safeguard.
