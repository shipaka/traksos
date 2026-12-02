# P12-09 AO–AQ — review-only client workspace

AO: fixed same-origin HTTPS quote/terms POST transport with canonical bearer, no cookies, redirects or retries, request byte cap 2048, response byte cap 16384, timeout and external abort. It rejects sandbox, inactive/changed session and unexpected content. No consent/order/payment endpoint. Actual root and Android WebView origin require coordinated tests.

AP: in-memory review session composes quote lease and AN decoder, explicit grant fingerprint including actor/employer, generation, vehicle, approved specialties/payment methods and accepted offer references/labels. Invalidates and aborts pending requests, rejects changed terms and expired quotes. Parent must supply actual server-backed grant and revoke on account/offer changes; labels are not independently fetched here.

AQ: React workspace uses existing card/field/banner style, description and payment selection, quote and terms display, clears on input/account/offline/visibility changes, no automatic retry, no purchase or consent capability. Not mounted in existing client cabinet, no design changes to agreed layouts. Canonical offer text/link presentation, actual payment authority and order creation remain release gates. Eight synthetic tests authored, not run/typechecked; browser/Android/accessibility and network/PG/CI still required. No main/VPS/active settings.
