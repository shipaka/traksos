# Mini · HD/trailer independent R/E evidence intake

20 December 2026 · #447/#432. Owner's scope: trucks, tractors, trailers (no passenger vehicles). This is an offline normalization tool for owner-authorized, already-readable selected procedure rows, not protected data recovery, a command synthesizer or a live feature.

## Verified baseline

Ran against the supplied HD-only source anchor `matrix/systems.csv` in Mini-HD-Select.zip, the previously matched private Mini-HD-clear-profile-queue.csv, and the repository trailer-module coverage matrix. Full keys (protocol, Sim, catalog SystemId, init) and every source row must match exactly; another Sim or an exact init match alone is insufficient.

| Scope | Read source status | Erase source status |
|---|---|---|
| 855 HD full profiles / 1102 source rows | 855 NO_EXPORT | 855 NO_EXPORT |
| 38 trailer reference modules/families | 0 exact variant exports | 0 exact variant exports |

This is the result with **no supplied readable selected E/R exports**, not a claim that the procedures are unsupported or that there is no read-only code in Mini. Previously captured Actros read/clear events, generic J1939 and other source evidence are separate namespaces and are not mapped by assumption. Trailer rows describe reference module/family identities, not an exhaustive set of full OEM profiles.

The user's uploaded filename inventory was rechecked: the matching executable names are only the two driver installers, dpinst_32bit.exe and dpinst_64bit.exe; no concrete diagnostic application/provider executable surfaced. Existing supplied DLL and database audits show external procedure-provider contracts, not actual selected R/E data. The owner was asked for the actual installation file list (no credentials or license keys), or a supported authorized readable export. This stage does not repeat passenger catalog research.

## What the importer does

- Accepts independent read and erase evidence; an omitted operation remains NO_EXPORT, explicit unknown is distinct from explicit unsupported.
- Uses the observed E/R row class selectors for the already-selected ordered exported rows. Rejects malformed/mixed-operation rows and boundary-only evidence. Retains the first erase selector's P73-vs-other distinction and mixed-selector flag. No interpretation of the remaining fields or execution of the special branch.
- Requires exact transport, route, memory scope, conditions and response rules declared by the source for each present operation. Body-only fingerprints and full ordered/context fingerprints are distinct. Same rows never imply interchangeable blocks.
- Conflicting substantive evidence is flagged per operation; it does not block recording the other operation's independent evidence.
- Trailer records use the separate module reference ID plus exact part, hardware revision, software revision and protocol variant. Variant keys do not propagate to siblings or prove complete module/family coverage. Passenger/unknown scopes and unlisted references rejected.
- Output is a private evidence summary with exact key fingerprints, counts and statuses, not raw procedure strings. Nothing is sent to a vehicle. No new clearance or runtime route publication.

## Input and run

```sh
python tools/autocom_hd_er_intake.py \
  --scan-zip /private/Mini-HD-Select.zip \
  --hd-queue /private/Mini-HD-clear-profile-queue.csv \
  --trailer-matrix docs/trailer-module-coverage-matrix-2026-12-04.tsv
```

Add `--export /private/authorized-normalized-export.json` for one or more already-readable sources (maximum 20). Schema 2 is our own intake format, not a claim about the proprietary format or a way of obtaining it. Its object fields are `schema` (2), `source_sha256` (declared original source hash), `records`. The loader rejects duplicate JSON keys. Original export authenticity and declared original hash still require separate verification.

Each record has scope HD, full `profile_key` and exact `source_row`; or scope TRAILER, `module_id`, explicit `source_ref` and `variant` with `part_number, hardware_revision, software_revision, protocol_variant`. Both shapes contain at least one of `read` and `erase`. Each operation contains status alone (unknown/explicitly_unsupported) or status present plus `context` (transport, route, scope, conditions array, response_rules nonempty array) and ordered selected `rows`. The structural row classifier does not prove execution order or select a Sim from the unfiltered manufacturer table; selection must come from the authorized source. Do not populate missing context from catalog hints.

19 synthetic tests exercise independent operations, exact binding/source refs, missing/duplicate/conflicting data, body/complete context differences, special erase selector, scope restrictions and trailer revision separation. Original 855 profiles and trailer matrix were checked without synthetic evidence mixed into the real baseline.
