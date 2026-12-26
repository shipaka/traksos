# APK packaging inventory (metadata only)

This report is separate from the Kotlin source fingerprint. It hashes the
whole APK and every ZIP file entry without extracting or printing material
contents. It records only APK-relative paths, uncompressed byte counts,
SHA-256 hashes, declared packaging variant and packaging class. Unknown
entries are marked `unclassified-review`, not approved for distribution.
Resource classes are not licences or evidence of source rights.

The existing Mini CI produces debug-review and ordinary-release reports after
their respective source-fingerprint checks. The `ordinary-release` variant
must omit both MAZ review TSVs and the four allowlisted pilot-workshop research
JSONs; the `debug-review` flavor must contain the exact existing six. The
inspector also understands `founder-pilot` for the same existing Gradle
allowlist, but this change does not wire, build, sign or publish a pilot. The
flavor is declared by the CI invocation, not inferred from signatures.
Unclassified entries need independent review; this inventory does not grant
permission, prove licensing, authenticate a signer or prove physical diagnostics.

The code's classification describes packaged paths, not the provenance of
text inside them or the content of compiled resources/DEX. A separate
source/permission register must record source, version, permitted use,
redistribution approval and HOLD where applicable. Preserve research; decisions
about distribution/visibility are separate. Diagnostic raw code handling and
unknown labels are not changed by this metadata check.

Run from mini-diagnostic:

    python tools/apk_asset_inventory.py app/build/outputs/apk/debug/app-debug.apk --flavor debug-review --output mini-debug-asset-inventory.json
    python tools/apk_asset_inventory.py app/build/outputs/apk/release/app-release-unsigned.apk --flavor ordinary-release --output mini-release-asset-inventory.json
    python -m unittest discover -s tools -p test_apk_asset_inventory.py

Do not treat a metadata report or its hashes as a release signature, licence,
deployment approval, private-source permission, or physical validation.
