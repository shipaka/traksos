# TrakSOS: navigation UX pass — 2026-12-07

Scope: existing account menu on desktop and role menu on compact browser / Android WebView. Approved 617/618 assets, public page composition, bottom-tab order, role visibility, routes, payment and backend unchanged.

- Correct stale last-child flex selector so the 25px disclosure stays fixed and long Russian titles use available space.
- Keep an open account menu when keyboard focus is inside it even if the mouse leaves. Escape, outside click, route change and existing pointer-only close remain available.
- Extend existing local role visual sweep: verify real compact menu at 320/390px, collapsed/open controls, 44px touch targets, text/chevron bounds, hit targets, exact duplicate destinations and profile, plus keyboard focus/Escape on PC for all nine fixture roles. Save two extra real screenshots per role; no production requests.
- CI and screenshot review required. No claim of physical phone acceptance.
