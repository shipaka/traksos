# Mini · Exact selection / observed operation join (20 Dec 2026)

#447/#432. A separate evidence intake method: relate an explicitly recorded
catalogue selection to a specific observed operation reference, without
deriving a profile from a CAN identifier, local block label or short name.
The operator declaration does not prove ECU identity, correct ECU variant,
full procedure, or authorization. No diagnostic transmission or generator.
Existing readable R/E exports still use the separate #2088 intake contract.

## Actual offline result

The supplied HD ZIP and queue were independently validated against each
other, covering all 855 full keys / 1102 exact source rows. The separate
trailer matrix contains 38 unverified module references, not 38 exact
hardware/software variants. The previous actual original-capture report
contains 27 observation references: 20 read and 7 erase. No exact selection
manifest was supplied; all 27 remain NO_SELECTION. No additional read or
erase bytes or exact OEM/trailer bindings recovered. Previously recorded
local Actros labels must not be re-used as trailer identities.

The selection bridge pins a hash of the three exact catalogue files and
the observation report itself. It checks every selection against the exact
frame pair, capture digest, operation kind, request and reply fingerprints.
HD requires the literal Protocol/Sim/SystemId triple and an exact source
row; ambiguous triples fail. Trailers require separate reference module and
explicit part/HW/SW/protocol variant, not a generic WABCO/Knorr/Haldex name.
Each actual operation has its own declaration: read does not imply erase.
Conflicting entity declarations retain both candidates under CONFLICT and
neither counts as a context match. Repeated identical selection declarations
do not inflate observed operation counts. PAIR_ONLY never upgrades to a
context-qualified reference. The report retains fingerprints, not payloads.

## Reproduce

Generate the original observation report by the procedure documented in
autocom-observed-operation-catalog-20261220.md. Then:

```sh
python tools/autocom_selected_observation_bridge.py \
  --scan-zip /private/Mini-HD-Select.zip \
  --hd-queue /private/Mini-HD-clear-profile-queue.csv \
  --trailer-matrix docs/trailer-module-coverage-matrix-2026-12-04.tsv \
  --observation-report /private/observed-operation-catalog.json
```

Add one or more `--selection /private/selection.json` arguments only if the
recording operator actually documented the respective exact selections.
The private JSON input envelope is schema 1 with fields
`schema`, `observation_report_sha256`, `catalog_sha256`, `selections`.
The two hashes come from the baseline output. Each selection is an object
with exactly `observation` (copy the specific reference object in
observation_details) and `selected`. For HD, selected has scope "HD",
protocol, sim, system_id, source_row; strings are literal (leading zeroes
are significant). For trailer, selected has scope "TRAILER", module_id,
variant (part_number, hardware_revision, software_revision,
protocol_variant), source_ref. The actual accompanying capture and
selection notes remain private. There is deliberately no auto-fill using
local recorded block labels.

Digest checks bind the declaration to the exact input files; neither the
declaration nor the observation-report JSON is authenticated by this tool.
The report must be independently regenerated/validated from the underlying
capture before relying on it; the current Actros-specific producer is not
a universal trailer decoder. Context/liveness remains unverified even if
a declaration matches. The absence of a declaration does not prove that a
profile lacks read or erase support. This method requires new source
evidence to move beyond the original 27 observations. No proprietary raw
content or user-specific capture data committed.

12 focused synthetic tests (not mixed into the actual result): wrong
triple/row, wrong references, missing trailer variant, digest mismatch,
conflicts, duplicate claims, separate read/erase, pair-only preservation.
