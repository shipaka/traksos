# Autocom — ODX/PDX and ECU profile acquisition — 04.12.2026

Continuation of PR 473; Autocom interoperability research, no new DTC entries or live commands.

## Verified source findings
- https://www.asam.net/standards/detail/mcd-2-d/ : ODX 2.2.0 models diagnostic requests/responses, trouble codes, parameters, communication settings, ECU variant coding and other functions. XML serialization and reusable ECU descriptions. https://www.asam.net/standards/detail/mcd-2-d/wiki/ describes variant matching through recorded identification data. https://www.iso.org/standard/41207.html confirms ISO 22901-1 model scope. ODX is ECU-layer data, not a CDP+ wire specification; an ODX dataset can include write/coding/flash services and must never implicitly authorize them.
- https://www.iso.org/standard/78387.html : ISO 22900-2 D-PDU API is a separate interface to a modular VCI. https://www.iso.org/obp/ui?_escaped_fragment_=iso%3Astd%3Aiso%3A22900-3%3Aed-2%3Av1%3Aen : D-Server API supports ODX and D-PDU. No confirmed D-PDU API or ODX runtime for CDP+ found; do not assume interchangeability with ICON or J2534.
- https://github.com/mercedes-benz/odxtools : MIT-licensed parser/codec/toolkit, documented list/decode/compare functions and synthetic somersault sample (https://github.com/mercedes-benz/odxtools/blob/main/examples/mksomersaultpdx.py). Useful for independent offline reference checks. Its software license is distinct from licenses for OEM datasets. No library copied, installed or imported into TrakSOS at this stage. No use of tool's live sniff or encode features. No real OEM database acquired.
- https://autocom.se/en/apex-integrations : manufacturer explicitly advertises REST/WebSocket diagnostic APIs, managed diagnostic runtime and diagnostic database, mentions ODX/OTX and SOVD as integration directions and DLi as historical/internal library. Contact connect@autocom.se. This is stronger evidence of a potential official integration path, not evidence that raw ODX/PDX export, legacy CDP+, Android, offline access or specific truck/trailer coverage is included. Request commercial terms, supported VCI revisions, local/offline mode, read-only scopes, data rights, example reports, sandbox and per-vehicle coverage before any commitment. No message sent or purchase made.
- https://github.com/autocom-diagnostics/autocom-vehicle-diagnostic/blob/main/README.md continues to disclaim CDP+ compatibility. No newly established CDP+ truck/trailer sequence located.

## Implemented offline first-stage file inventory
tools/autocom_odx_inventory.py supports authorized local ODX XML files and PDX ZIP packages. Counts only whitelisted declaration tags: variants, protocols, service/request/response, DTC, matching parameters, communication parameter references, jobs and flash/config definitions. Includes fixed size, count and depth bounds, rejects DTD and entities before expansion, encrypted/symlink/path traversal/case-colliding ZIP members and invalid XML. No extraction to disk, no external resource fetching, no interpretation of request bytes, service execution, package signature validation or raw output. No dependency added. Counts are literal declarations, not unique DTCs or resolved service counts; repeated definitions, references, namespaces, inheritance and overrides are not resolved. Skipped members are not validated as ODX. Not a complete schema validator or security certification. Never publish licensed data without explicit rights.

Local usage for an authorized file:
python3 mini-diagnostic/tools/autocom_odx_inventory.py /private/path/authorized.pdx

Five synthetic unit tests executed locally with Python unittest, all passed. Exact local git blob hashes checked against GitHub: implementation d4be069b378cdc3e4b6f7e495887979f3a01fa02; tests 53c003f17e164df8bfdf95109807a5cb06effafa.

## Next steps
1. Obtain licensed sample diagnostic descriptions for known truck/trailer ECU variants, not encrypted Autocom databases.
2. Resolve references and inheritance using a reviewed offline ODX parser; compare exact variant-matching criteria with captured identity responses, document ambiguous matches.
3. Restrict any derived read-only profile to source revision, exact ECU identifiers, bus route and independent bench capture. Never map every service to a live action.
4. Only then derive legally redistributable DTC references into the common mini-diagnostic/techbase pipeline with provenance. No new code definitions counted in this stage.
5. Keep CDP+ transport and OEM ECU descriptions as independent validation gates; a matching ODX request does not verify Autocom command encoding or physical connection.

PR 473 at start: head ce658769fa0eedd8553c94dfdc8d9e3d1db16574, 52 commits, open, mergeable=false. No merge, main modifications, full CI, APK or hardware tests in this stage. New local unit tests cover only the inventory.
