# Mini #447: independent J1939 record cross-check · 2026-12-23

Related to #447 and #432. Applied to the current native CAN and CDP+ normalized
DM response decoders. No changed VCI requests, physical route selection,
vehicle permissions, firmware or external calls.

Independent public references (no source code imported):
- https://www.csselectronics.com/pages/j1939-73-dm1-diagnostic-message-dtc
  illustrates a real DM1 without active codes, with two lamp bytes, one zero
  record and two FF padding bytes, and explains multi-record DM1 and CM/OC.
- https://github.com/DanielMartensson/Open-SAE-J1939/blob/main/Src/SAE_J1939/SAE_J1939-73_Diagnostics_Layer/DM1.c
  independently shows the 19-bit SPN, 5-bit FMI, 7-bit OC, and conversion bit
  layout. Used as a comparison, not a dependency or copied implementation.
- https://pyramidsolutions.com/unsecured/support-documents-drivers-downloads/Monitoring_J1939_Diagnostic_Trouble_Codes.pdf
  distinguishes previous DTCs from present lamp status in DM2. The native
  decoder rejects contradictory zero DM1, but does not apply that rule to
  previous-memory observations. The existing CDP+ completeness policy remains
  conservative and unchanged for all messages.
- https://docs.proemion.com/docs/parsing_definition_configuration/j1939_diagnostics/
  explains why old CM=1 conversion needs ECU-specific method information.

Existing CDP+ policy excludes all-ones SPN; the native decoder previously
reported that value as an ordinary code. Both paths now interpret the same
four-byte record through one implementation. The full native CAN parser still
rejects an ambiguous mixed list; CDP+ preserves recognized records and the
existing completeness checks mark missing/ambiguous records partial. No
placeholder is promoted to a complete zero list. Old conversion method bytes
remain available in native offline observations; CDP+ does not invent an SPN.

Regression tests include the published zero DM1 structure, active lamp
contradiction, DM2 separation, 1024 combinations of upper SPN bits/FMI/OC,
unavailable SPN, legacy conversion, mixed sentinels, and multi-record lists.
These are application-layer fixtures, not a capture of CDP+ over Bluetooth.
Full Android CI and physical acceptance remain separate.

OEM next source path: existing tools/autocom_odx_inventory.py inventories
authorized ODX/PDX declarations. Actual service definitions need licensed
variant/communication data; a matching SID alone does not establish a live
route. Open source J1939/RP1210 and ODX reference tools are not CDP+ firmware
drivers. No OEM profile activated by this work.
