# Mini Diagnostic launcher identity and visual CI — 2026-12-04

- New native app icon: graphite background, amber ECU outline and white diagnostic trace. Adaptive icon for Android 8+, vector fallback for API 24–25. Existing TrakSOS wordmark, splash and approved interior artwork are preserved.
- PR #497 run 47311266629: demo, reference-export and bench-firmware passed; visual-review failed because the home CTA is now “Подключение” (approved current UI) while the screenshot script expected the old “Подключить адаптер”. Align the expected home label without dropping assertions; additionally tap the home CTA and require the actual offline connection screen.
- No changes to applicationId, versioning, signing, stored data, authentication, diagnostic transport or ECU access. The icon is a new visual proposal, not yet verified by a launcher screenshot or on a physical phone.
- Release gate: all required checks green on final integration head, physical visual review, persistent pilot signing and higher versionCode, verified HTTPS release publication and actual update-over-install. No production publication from this branch.
