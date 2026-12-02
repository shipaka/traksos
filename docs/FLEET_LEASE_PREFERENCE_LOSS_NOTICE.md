# P12-07 — draft loss and uncertain save notices (stage S)

Extends R, #342/#355. A changed expired draft now produces a generic draft_lost notice; an unchanged expired read does not. No expired draft is exposed or submitted. A failed explicit refresh retains the warning until a successful fresh read.

The root client distinguishes lifecycle suspension (visibility/page/network events) from hard authentication/authority invalidation. Suspension may retain only a generic draft_lost or unconfirmed notice, associated in memory with the exact actor/session/scope/generation/edit capability. The draft, edit intent and editor state are discarded. Notices are hidden without a live grant and cleared on a different grant or hard invalidation. Parent must signal every authority/session transition; no same-value ABA inference is made. Outstanding transport is not released by suspension.

The existing panel displays a short Russian warning and the existing explicit reload button. A late write acknowledgement after invalidation cannot confirm the write; a subsequent GET is a current snapshot, not historical proof. No automatic replay, new storage, cross-session draft recovery or durable process-death receipt. The original intent/CAS protections remain required.

Six synthetic scenarios authored, not run or typechecked. Browser/WebView lifecycle integration, independent parent grant wiring, actual mount, PostgreSQL and combined CI remain. No shared app/API/CSS, active DDL, activation, merge or deployment.
