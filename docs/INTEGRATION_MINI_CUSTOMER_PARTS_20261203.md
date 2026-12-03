# Integration handoff: Mini Diagnostic annotations and customer-supplied parts

Status: CODED / STAGED ONLY — NOT VERIFIED, NOT MOUNTED, NOT MERGED, NOT DEPLOYED.

Coordination #432 claim 7368944118. Base c2aae64e22ed281787a358e0f22e8b55a0aaa405. Frozen Mini S 76126c87adfc7e2d6367f71954ee9a3a8b8e62d0 (#432 7368746931), customer parts I 7894e6bcf70f9939aef7726f9525e97b518452f9 (#432 7368760417). Both deltas computed against f68f4d05fc6e9093bd3dba35b1afb2c2a2b25939, and checked against current main and the in-flight #445 fd2062ef73430b6e917cfdfcec59e58043db2644. Exactly 62 + 45 disjoint paths transferred byte-for-byte; no collisions with each other, #443 or #445. All current main paths outside those deltas remain unchanged. Both histories retained. Source branches remain authoritative for subsequent changes; never independently merge both the original and the integrated snapshot.

## Unresolved gates (not activation)

- Mini: canonical organization/action/report grants and monotonic authority epoch, live rate limiter, trusted photo processor and keyring, independently authorized upload preflight, retention/disposal/erasure, actual root/worker/UI wiring, candidate SQL review and real PG/HTTP/device/CI. Do not equate annotation coverage with ECU support or DTC decoding.
- Customer-supplied parts: canonical proxy-derived identity and HMAC custody, pre-parser root admission, approved source/actor authority, photo worker and deployment dependencies, active DDL review, retention/privacy, live PG concurrency and HTTP/browser/Android acceptance. No shared app/main/order screen or Docker integration at this stage; no purchase, payment or fitment claims.
- Both: preserve default-off behavior and existing approved UI, reconcile subsequent source releases and current main before any PR or activation. No active migrations added by this package. The source tests have not been independently compiled or executed here. No broad CI rerun while #445 is active.

Integration order: first current #445 gate; then compare cumulative source updates, compose only canonical root hooks under explicit claim, review inactive UI reachability inventory by exact hash, run one fresh combined CI and independently accept privacy/security/role behavior before merge or activation.
