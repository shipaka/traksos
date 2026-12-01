# Mini → TechBase snapshot transport — 2026-12-01

Current baseline PR #415: expected 3818 lookup keys across truck, Bendix Advanced, reefer and heater groups. This stage adds transport and validation, not new fault keys. All legacy trailer groups are not included yet.

Export on a trusted development machine:
```sh
cd mini-diagnostic
./gradlew :app:testDebugUnitTest --tests '*TechBaseSnapshotJsonTest' -PminiReferenceExport=true
```
If using system Gradle instead of a wrapper, use the same task and flags. Output: app/build/exports/mini-reference-v1.json and .json.sha256. The export is built from the same in-process snapshot as the Android catalog, with stable sorted composite keys, UTF-8, source and scope, and research_only publication state. Hash is integrity metadata, not signature or proof of authenticity.

From repository root, after dependencies are installed:
```sh
npm -w server run check:mini-reference -- mini-diagnostic/app/build/exports/mini-reference-v1.json "$(cat mini-diagnostic/app/build/exports/mini-reference-v1.json.sha256)"
```
The server checker accepts only bounded local files, exact schema, unique ordered family/format/code keys, HTTPS source references, valid strings and optional pinned checksum. It returns counts and digest, not a public API, and does not change the generic diagnostic_codes database or fetch source URLs. An internal exact-match index is implemented for a later approved import. Research labels/partial codes must not be presented as confirmed fault causes. Review source rights, exact applicability, safety labels and all missing trailer groups before production publication. Tests authored for deterministic encoding, key collisions, scope and integrity. No CI pass, APK, actual full export execution, database import, web UI or server deployment claimed. Stacked on #415.
