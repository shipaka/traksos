# Persistent mobile connection status

Owner requested status visible in every diagnostic section. Fixed banner outside scrolling content on Android diagnostic, history, settings and trailer demo screens; connection context also added to main diagnostic dialogs. Distinguishes adapter SPP opening/open during probe from completed and closed historical checks. ECU connection remains explicitly unavailable; demo never implies physical link. Bluetooth availability, permissions, pairing loss and last failure shown independently. Foreground-only one-second health checks; active probe stops on known lost Bluetooth health, socket status clears on completion, cancellation or backgrounding. Status details give full previous result and navigation to connection screen. Six model regression tests added. Some legacy/secondary dialogs and real-device layout still need visual review. No live truck ECU transport or new commands enabled. CI and APK unverified; separate branch based on PR #450.

## 29.12.2026 — acceptance clarification (offline model, not implemented)

The owner's v12 field feedback concerns two separate states: the phone ↔ adapter connection and the current operation on a vehicle block. An unsuccessful read must finish the current operation, not be interpreted by itself as a radio switch-off, proven adapter disconnection, successful empty result, or consent to repeat the operation. The user distinguishes stopping an operation from an explicit disconnect.

Scope: this section is an acceptance contract for a future view-state review using only fictional results and an inert/mock action recorder. It changes no current behaviour, permissions, connection lifetime or recovery policy, sends no requests, and does not authorize hardware or field tests.

### State matrix

| Fictional event | Required UI and saved-result evidence |
| --- | --- |
| Operation fails; independent phone health remains enabled and an independently observed adapter state remains current | Mark operation failed or partial as appropriate; show phone and adapter state separately. Preserve prior validated results with their original status. Do not invent a disconnect or a new operation. |
| Operation fails; last adapter observation is no longer current | Show adapter state as last known / not confirmed, not currently connected or radio off. Keep the error/partial result. No automatic replay. |
| Adapter link genuinely lost while phone Bluetooth remains enabled | Show phone Bluetooth enabled and adapter link unavailable separately; preserved results remain readable, not a clean read. No new operation from this observation. |
| Phone radio genuinely off, permission missing, or pairing genuinely lost | Show the corresponding observed state, not a generic failed ECU read. Existing results remain available. No automatic replay. |
| Explicit user disconnect | Show the completed disconnect only when confirmed; otherwise retain the existing unconfirmed-disconnect warning. Previously saved errors remain visible; no automatic new operation. |
| A late/duplicate fictional result arrives after a failed or stopped operation | Do not overwrite another operation's saved result or create a new operation. Keep its failure/partial/previous evidence distinct. |

A future test must use isolated state fixtures, independent phone and adapter observations, and a mock recorder of UI operation intents. Assert that the operation-intent count does not increase after failure, loss, explicit disconnect or late event; an old validated error is still present and a missing response never becomes a zero-error result. This is a product acceptance criterion, not a transport implementation proposal.

### Baseline evidence and gaps

- Main `e67f34037dbd9c5dc4018f369befa030239a4589`: `MiniConnectionStatusTest` already covers a retained connection not claiming ECU connectivity, historical results not treated as an open link, true Bluetooth health failure overriding old status, and failed/cancelled status. The separate narrow-banner patch #2341 clarifies display only.
- The current presentation derives retained-link status using a successful link result; the Home completion path clears the session-display flag for other operation outcomes. Therefore the desired case “read failed, independent adapter state still current” is **not established by the current UI projection or a prior successful check**. Source alone does not establish whether the radio actually switched off.
- Existing synthetic lifecycle/supervisor/reconnect tests cover other aspects of cancellation, transport failure, loss and recovery; they do not prove this newly clarified end-to-end non-replay and saved-result criterion. Do not infer it from a passing existing test or claim a fix from this document.
- Validation today: source and existing test inventory reviewed; no implementation, new automated test, emulator session, live device, packet capture or field result. No acceptance or deployment claimed. A later owner can implement and verify the isolated UI/state acceptance case separately once the necessary independent state is available.
