# Autocom research integration — 2026-12-04

Reconciled #473 exact head 3937a61fd921abcce9e4c56406cc37b22a56b4ce against main 0617a50e0c67b1a5b7350e3d2019f932ac0e0fcb. Compared blob IDs with common ancestor c2aae64e22ed281787a358e0f22e8b55a0aaa405: 31 research files did not overlap main changes, one (TruckReferenceExport.kt) required reconciliation. Retained the main shared bulletinFormat resolver, adding the exact observed Autocom report format.

Research branch tests expect 2210 bulletin records versus 1903 on main (+307, not yet verified by integrated CI). Includes Allison, PACCAR, Detroit, Volvo MID 130/223/144, DAF XF105 six report scopes, WABCO EAP and OnGuard. The 14 observed report entries are lookup-only, explicitly excluded from Android repair cards, signed repair keys and server repair eligibility. Added server and Android regression coverage. USB descriptor inventory and offline capture analysis are observational only; no active ECU commands, hardware compatibility or vehicle testing claimed.

PR #486 is independent and pending CI. This branch is built on current main, no forced update or deployment. All integrated CI, snapshot parity and main checks must pass before merge. Recompute final export counts from artifacts, not projections.
