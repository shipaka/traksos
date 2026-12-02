# P12-19 — Private session and static cache isolation (S3)

Related #355/#345/#107/#335, journal #278. Extends S1/S2. Existing
session transport, shared screens and service-worker build unchanged.

## Authored candidate

`e2e/privateSessionIsolation.mjs` compiles the actual web API module using
the existing esbuild dependency and loads it into Chromium with a mobile
viewport and synthetic origin. Every network route is intercepted; no
real API, customer, authentication provider or VPS is involved. Mock
fetch responses exercise the actual module's asynchronous behavior.

Six browser cases:
- old JSON response after account change;
- late 401 must not clear a new token;
- late private image body after logout, no object URL;
- identity, draft and idempotency storage cleanup on account change;
- actual cross-tab storage event on logout;
- current-session 401 clears token/identity and emits expiry event.

A seventh case exercises the real service-worker template fetch handler
in a Node VM with synthetic static allowlist and cache. Dynamic API,
documents, payment, export, uploads, unknown static paths, foreign
origins and POST must not be intercepted. Allowed static shell may be
read offline; missing static content returns 503. It is not a real
service-worker install/activate or CacheStorage browser test.

Run later from repository root with installed project dependencies and
Playwright Chromium, in an isolated CI stage:
```sh
node e2e/privateSessionIsolation.mjs
```
Not executed or typechecked in this stage. No shared workflow modification.

## Static review: remaining boundary

At base 7d4afffb, api.ts guards most HTTP/image responses by comparing the
bearer value at submission and completion. A token A -> B/null -> A
transition could defeat equality alone if the same token becomes current
again during the request. This is a source-level observation, not an
observed incident. The WebSocket transport already uses a generation.
A future coordinated change should add a monotonic session generation
for HTTP/image/hash operations and fence cached payload publication by
the actual authorized workspace/role; no generation persisted as a
replacement for server authorization. Same-token cabinet or organization
changes require a separate authoritative workspace boundary, not just
a bearer comparison. Existing #300/#108/#311 and other shared auth paths
must be reconciled before changes.

## Native device and full application acceptance still required

Mobile Chromium exercises the shared web transport but does not prove
Android WebView/native bridge correctness. Real device/emulator acceptance
must cover sign-out while downloads are in flight, native stored token/PIN
and biometric unlock, process death, background/foreground, Android back
button and deep links, switching roles/organizations, stale object URLs
and old screen rendering, offline account switch, WebView/cache storage.
Test both successful current-session rendering and denied old-session
rendering using synthetic accounts. Add real service-worker lifecycle
and cached-response tests in browser, and coordinate CI schedules.
Do not declare P12-19 complete before these checks and S1/S2 pass.
