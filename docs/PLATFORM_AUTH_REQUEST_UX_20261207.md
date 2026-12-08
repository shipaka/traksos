# TrakSOS UX: compact auth and request forms (2026-12-07)

- Existing browser login/registration/partner dialog: account for safe areas and available height, 44px close/control targets, wrapping labels and narrow registration options.
- Existing order form: wrap stage labels; retain fixed portrait call action; on short mobile screens <=480px use in-flow call bar so fields remain accessible.
- Authentication, SMS, pricing, consent, permissions and submission handlers untouched; approved 617/618 assets and mobile tab order untouched.
- Extend local Chromium auth and SOS pricing tests at 320px and 640x320 without SMS or live order creation. CI and device review pending.
