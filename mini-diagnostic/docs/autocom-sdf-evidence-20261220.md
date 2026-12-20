# Mini · supported SQL CE source acquisition (20 December 2026)

#447/#432. Distinct from literal byte/name scanning of already supplied
files and all-brand catalog reconciliation. Ordinary Microsoft SQL Server
Compact 3.5 API on the owner's Windows PC, no decoding or protected access,
no password attempts, no application execution, no hardware I/O.

## Actual private source manifest

All 1,102 HD anchor rows and 855 profile keys crossvalidated by existing
hd_index. 215 explicitly bus-named keys are excluded from this query lane.
640 remaining name-candidate keys, 528 distinct literal protocol names
(including four supplier-name keys, not asserting cargo or ECU identity).
38 trailer module references kept as a separate count. No exact trailer
protocol identity is supplied, so no trailer payload is selected by a
guessed module string. Passenger and mixed-use non-HD profiles excluded.

Seven original SDF files were hashed directly:
- BrandSpecificData01.sdf, 84,103,168 bytes
- BrandSpecificData02.sdf, 62,017,536 bytes
- diagnostic.sdf, 17,760,256 bytes
- RUS.sdf, 49,041,408 bytes
- x.sdf, 299,237,376 bytes
- vr_support.sdf, 4,608,000 bytes
- xGLocate.sdf, 917,504 bytes

Private Manifest.json records full SHA-256, bytes and exact HD name/key
memberships. No source binary or raw name-list export committed to Git.
Duplicate provided database copies are not new evidence. If a local file
differs in hash/size, report HASH_MISMATCH; do not silently substitute a
different installation version.

## Owner-side Windows step

1. Close Autocom. Extract the private ZIP to a local folder (not a shared
   or automatically synced folder). No connected vehicle is required.
2. Run START-SDF.cmd. It uses ordinary Windows PowerShell, preferring
   32-bit for the supplied installation. Default root is the installed
   Autocom folder; if not found, enter the path where you keep the SDFs.
   Alternatively drag a local folder of exact SDF copies onto START-SDF.cmd.
3. Review the shown path and type READ. Wait until a
   Mini-SDF-Evidence-*.json file appears beside the script.
4. Review locally before sharing the JSON. It can contain private
   literal row candidates from the matching database only. Do not send
   unrelated data, passwords, licenses or the temporary database copies.

If execution policy blocks the script, do not disable security policy.
Use the normal permitted execution method or request assistance. It uses
the installed SQL CE 3.5 provider or the known installed Autocom provider
with matching assembly identity, not a random downloaded DLL. A missing
provider, failed open, hash mismatch or schema/query failure is a result,
not proof that no procedures exist. No password is requested or tried.

## Ordinary read-only procedure

Microsoft's documented SQL CE 3.5 connection setting is Mode=Read Only:
https://learn.microsoft.com/en-us/previous-versions/sql/compact/sql-server-compact-3.5/ew0d66d7(v=vs.90)

The script copies one matched SDF into a random temporary directory, opens
the copy with read-only mode, obtains ordinary INFORMATION_SCHEMA.COLUMNS
metadata, and uses bounded parameterized SELECT by literal HD name in
explicit protocol-name columns only. SQL collation is independently
checked with ordinal exact matching. No data query for credentials,
security/configuration or license tables. It selects only eligible named
text columns (r_cmds/e_cmds and a small explicit read/erase alias list)
alongside the literal protocol name; structurally matching R/E cells
are private candidates. A null, unrecognized, oversized or non-R/E cell
is not an operation. Neither selected column name nor prefix is a complete
runtime context or physical ECU. Up to 128 accepted cells per database,
40 names per batch, 256 observed rows per batch, 64 candidate name-column
probes, 5,000 schema entries and 180s elapsed check between queries per database. Truncation
or failed probes must remain separate from a complete qualified search.
SQL CE does not provide a real command timeout; the elapsed check cannot
interrupt a blocked individual provider call.
The original file and temporary copy hashes are rechecked after use.
Temporary copies are removed in finally; if interrupted, review any
remaining Mini-SDF-* temporary directories locally. No Autocom settings
or source files modified. No secret/error-message values included.

The independent Python validator refuses unknown/duplicate names,
unbound cell/field, failed-file data, source identity mismatch, mixed
R/E text, and incomplete file results. Candidate rows are separated into
pre/body/post via the existing ordinary textual classifier; only hashes,
counts, filename/table references and the number of possible full keys
are emitted by default. Every returned operation cell is
NOT_FULL_KEY_BOUND. Zero verified full key/variant bindings and no TX
authorization even if a cell is readable. Need selected profile context,
exact row reference and response rules in the existing #2088 intake.

## Reproduce

    python tools/autocom_sdf_evidence.py manifest --scan-zip /private/Mini-HD-Select.zip --hd-queue /private/Mini-HD-clear-profile-queue.csv --trailer-matrix docs/trailer-module-coverage-matrix-2026-12-04.tsv --output /private/Manifest.json --sdf <seven actual SDF paths>
    python tools/autocom_sdf_evidence.py validate --manifest /private/Manifest.json --result /private/Mini-SDF-Evidence-*.json
    cd tools
    python -m unittest -v test_autocom_sdf_evidence

11 synthetic contract tests (verified locally) include exact source
identity, actual anchor validation, excluded bus names, failed/missing
sources, duplicate/foreign names, unbound/mixed cell handling and static
read-only script contract. The Windows SQL CE provider and PowerShell
are not available in the Linux workspace: no actual database open or
script execution on Windows has occurred. New confirmed read/erase
commands = 0 at this stage. This is a new way to collect evidence using
ordinary supported APIs, not a claim that the source is readable.
