# P12-07 — lease HTTP module composition (stage P)

Related #342/#355. Extends O. The startup-only module composes the existing calendar GET and preference GET/POST registrars, their actual durable budget adapters and the M/N HMAC intent. It is not called from the shared app and is disabled by default.

Both features require the common production gate and their separate live feature gate; false or a thrown gate denies. Calendar read authority and preference edit authority are independently supplied canonical providers. A calendar grant never implies consent or edit rights. All dependency checks and budget/intent construction happen before route registration. Earlier exact or parameterized route matches are rejected, including a repeated module registration. The host must prevent later competing registrations and own startup error handling.

The aggregate budget is copied once and shared by both adapters, while read/write sublimits remain distinct. The intent key must differ from the budget key; this is only an accidental reuse guard, not a proof of independent secret generation. Approved keys, caps, clock, retention, feature gates and authority implementation are still required. Existing calendar role eligibility and stricter preference owner-only rule are unchanged; reconcile with the canonical owner policy before release.

Six synthetic module scenarios authored, not run or typechecked. Real PG schema/rollback/load, actual ACL and source completeness, app mounting, HTTP ingress, web/Android and combined CI remain. No migration, actual config, activation, merge or deployment.
