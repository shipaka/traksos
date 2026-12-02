# P12-16 — operator review panel

Prepared a passive, unmounted review card using existing card/stack/row/pill styles. No changes to approved screens, navigation, shared styles or finance actions. Manual refresh callback only; no automatic fetch, persistence, payment, document correction or permission issuance.

Strict decoding of the staged invoice review DTO rejects foreign documents, unsafe fields, inconsistent status/coverage and malformed evidence. The view separates six field states, historical snapshot coverage and external evidence coverage; unavailable evidence is not a successful check. It projects only approved field labels, counts and timestamps, no raw source/evidence identifiers or requisites. Matching means comparison only, not payment clearance.

The parent must independently hold a live document-scoped permission, exact session/grant/request generations, synchronized clock, expiry, and clear response on selection/auth/grant changes, visibility/offline events and refresh. Provisional 30-second display limit; parent must tick time and invalidate even while idle. No client-side permission check can replace server authorization. Transport and lifecycle not wired, no route mounted, no actual provider. Tests authored, not run/typechecked.
