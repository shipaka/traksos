# #432 — inspection + stationary ECU audit
Audit: https://github.com/shipaka/traksos/issues/432#issuecomment-7529360009
Claim: https://github.com/shipaka/traksos/issues/432#issuecomment-7529458125
Base: b31913c5e7bc4e12dd1066a50e1bf5c8eca4eeff

- TO-01 coded: explicit duplicate rejection, refresh and open authorized vehicle history; no retry of a known duplicate.
- TO-02 partial: visible support contact and case ID, no insecure document upload; operator-specific request/document exchange remains open.
- TO-03 coded: honest assigned-not-scheduled copy and support contact.
- TO-04 partial: unsaved draft warning and beforeunload guard; no persistence of sensitive notes or SPA navigation interception.
- TO-05 partial: stored notification via existing notifier, exact request/vehicle metadata; notification destination mapping belongs to concurrent notification package and still needs verified integration. No promise of push delivery.
- TO-06 coded: explicitly distinguish TrakSOS completion from official card issuance.
- ECU-01/02/03 coded: terminal state; read-only conclusion/history; exact selected quote amount/version/conditions (server prevents quote mutation after selection).
- ECU-04/05 coded: verified empty state; queue first and fold station address editor.
- ECU-06 partial: primary desktop/mobile tabs and account links use real ECU workspace; remaining secondary desktop/mobile menu paths need audit.
- ECU-07 coded: dedicated paged active/archive API; selected expert history matches existing detail ACL, pending only when verified; old inbox API unchanged.
- ECU-08 coded: explicit existing order or consultation paths, no automated paid order.

Existing real React ECU browser test extended with selected→closed scenario; existing database/API test extended for paging, access before verification, selection snapshot and archive access after revocation. Not executed locally. No official inspection, production, payments, real vehicles, or new public data access. Exact-head CI required, plus reconciliation with shared main.tsx/app.ts branches.
