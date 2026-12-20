# Mini · HD read/erase family comparison and representative batch

20 December 2026 · #447/#432. Original exact HD source rows only,
plus separately identified trailer reference modules. Equal literal
catalogue fields are a research hypothesis, never command reuse
permission. All 855 full profile keys remain distinct.

## Actual catalogue result

The supplied 1102 HD source rows and 855-key queue were independently
crosschecked. 494 full keys have absent init (literal empty or "*"),
361 nonplaceholder (33 distinct literal init texts, not interpreted).
No assumption that a nonplaceholder text is a complete init procedure.

| Comparison cohort | Groups | Multi-key groups | Keys in multi groups | All pairs | First pairs |
|---|---:|---:|---:|---:|---:|
| Same exact protocol name; distinct full keys | 627 | 172 | 400 | 289 | 172 |
| Same exact nonplaceholder Sim/SystemId/Init; distinct names | 236 | 83 | 208 | 202 | 83 |

No placeholder signature group. The two pair populations are disjoint
by construction; 491 distinct pairs across 573 exact keys. A separate
282 full keys have no peer in these two cohorts; do not omit them.

## First comparative batch

Choose two distinct keys per multi-key group. A key can fill one slot
on each axis; a bipartite integral capacity-2 maximum-flow calculation
maximizes shared slots. Each shared slot saves one selection. Maximum
flow is 33; attaining 2*(172+83)-33 = 477 proves minimum unique keys
for this *specific two-per-cohort objective*. 255 pairs, 477 unique
keys, 378 beyond this first batch. This is a minimal comparison sample,
not sufficient to establish support for all group members. Tie-breaking
prefers contrasting source sections and literal field differences
where available, not inferred makers, variants or physical routes.
No new physical tests requested or performed.

For each pair the existing exact HD source/export intake independently
normalizes read and erase. Equal body fingerprint with unequal complete
context is kept apart from equal complete exported context. Different
body, different availability, both explicit unsupported, conflicts
and insufficient evidence are distinct. Opposite operations are
never inferred. Trailer comparisons require independent exact variant
identities of the *same* reference module; 38 module references,
zero declared variants in actual inputs. No cross-module grouping.

The two original Actros PCAPs are already retained as 27 real observed
operations (20 read, 7 clear), without exact OEM catalogue selection.
They are not input as exact evidence here. No actual authorized
readable profile-row export was supplied: all 491 comparisons have
INSUFFICIENT_EVIDENCE independently for read and erase. Zero new
verified OEM read/erase or trailer bindings. No command construction,
live I/O or permission change.

## Reproduce

```sh
python tools/autocom_hd_operation_family_compare.py \
  --scan-zip /private/Mini-HD-Select.zip \
  --hd-queue /private/Mini-HD-clear-profile-queue.csv \
  --trailer-matrix docs/trailer-module-coverage-matrix-2026-12-04.tsv
```

Add `--private-details` to emit cohort digests/full profile-key pairs
and remaining keys for private comparison scheduling, not raw vendor
rows. Use `--export /private/authorized-normalized-export.json` only for
actual owner-authorized readable schema-2 exports under #2088. The
tool trusts neither hashes nor declarations as physical evidence;
reuse and test permission stay false. Repeated inputs are validated
before comparison. 11 focused tests include brute-force verification
of the minimum objective on a small synthetic cohort graph; all
fixtures are separate from the actual source counts.
