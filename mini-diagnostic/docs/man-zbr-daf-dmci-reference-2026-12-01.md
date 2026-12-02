# MAN ZBR / DAF DMCI — 2026-12-01

Added 69 ZBR family-specific SPN + source fault-kind keys from https://acu.su/code/man/108.html, selected rows 04400–06062. TYPE deliberately denotes source fault-kind numbering; not SAE FMI. Missing kind values and ambiguous 05600 type 0 excluded. No generic FMI conversion, priority/driveability advice, pin assignments or repair procedures copied. Generation unclear; preliminary source requires OEM confirmation.

Added 25 DAF DMCI P-code keys from https://truckmanualshub.com/files/f6b0bb22d9227c52c9d118f307206ea940cd40f93eac298ee7c6fce630d66a6a.pdf, PDF pages 1–3 visually reviewed. Selected factual short labels only. No repair instructions copied. Secondary translation, no confirmed model/year or ECU revision. Remaining pages not imported in this batch.

Total 94 added family-qualified keys, expected truck inventory 2111, combined snapshot 2830. Two specialist techbase links and regression tests added; server ingestion and CI not confirmed. No merge, live I/O or hardware validation. FFR and MAN EDC tables still require separate source and format review; do not infer missing FMI. Source rights review pending. Stacked on #405.
