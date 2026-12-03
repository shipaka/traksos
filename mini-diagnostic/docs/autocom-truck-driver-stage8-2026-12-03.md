# CDP+ stage 8 — Android-first evidence review

Owner explicitly requires phone-only operation: Android Bluetooth to CDP+/DS150E, no PC in the operational workflow. Native Kotlin RFCOMM remains the intended binding; no Windows service or remote desktop dependency is introduced.

Previous head 5b72d3439aff8ad6d98016bcaca23f76e9598bdc passed Android, server and screenshots workflows (47064344215, 47064344230, 47064344214).

New research lead: https://www.motorcarsoft.com/viewtopic.php?f=214&t=27375 — indexed forum post dated 2026-11-26 describes an Android/Linux/Windows diagnostic client with a Rust backend for CDP+/DS150E, package org.autocow.app, firmware 3201, limited vehicle tests. The full page could not be opened and no public source repository was found. This is not independently verified, licensed code was not obtained, no APK installed or recommended. Truck support not established. Continue looking for the author's public documentation or an authorized interoperability interface.

Implemented local Android document picker for a user-selected H4 btsnoop file, streaming bounded parser, observed RFCOMM L2CAP channel correlation and UIH frame checks, separated per direction and connection, count-only report. Four synthetic tests. Scope intentionally limited: no ACL fragmentation, credit-bearing UIH, ZIP bugreport extraction, device identity verification or automated capture. The user must already have an accessible individual snoop file from an authorized session; Android versions may restrict access. No raw file export, no live transmission, no app-level diagnostics of the ECU. This can reduce PC dependence for reviewing evidence but does not supply a truck command binding. No claim of physical readiness.

Latest changes not checked in CI. Remains in draft PR #446, no merge. Main blocker remains an authorized, verified CDP+ truck command/response and channel profile or a documented vendor SDK.
