# Clear dispatch — distinguish E/R body, boundaries, and special cases

Related #447, #432, #2059, #2061, #2073. Offline direct-reference audit
of 27 selected method bodies in the supplied diagnosis.dll, including
the row selectors and downstream dispatch. This explains procedure
selection, **not** per-profile command data.

| MethodDef RID (decimal) | Observed selection or consumer |
|---|---|
| 7702 getEraseFaultCodeCmds | Iterates e_cmds. Splits each row on space, checks first token equals E (uppercased); excludes rows whose second token begins with s or e (lowercased). Selected list retains original row strings. |
| 7682 getReadFaultCodeCmd | Separate R-row selector, with the same boundary-prefix checks. |
| 7670 / 7669 getEGroupPreCmds / PostCmds | Separate e_hash/e_cmds lookup and second-token S/E-prefix checks; context matters. |
| 7672 / 7671 getRGroupPreCmds / PostCmds | Separate r_hash/r_cmds lookup, not the E map. |
| 7747 canEraseFaultCodes | Calls manipulate_E_and_R_Cmds, then tests e_cmds.size > 0. A nonempty collection alone is not proof of a selected E body or successful erase. |
| 6512 ScanService.eraseDTCFromEcu | Checks status and nonempty selected rows before erase, references pre/post sender and separate communication/invalid-response handling. |
| 283 CarInterface.eraseFaultCodes | Examines the second token of the first supplied selected row. Exact case-insensitive p73 takes a separate OBDAdjustmentP73 path with OperationResult; other route calls OBDFaultcode.eraseFaultCodes. |
| 6250 / 6275 OBDFaultcode.eraseFaultCodes / sendAndRetry | References OBDData row fields, UI/confirmation, send/retry, response checks, reconnect. Row-specific data is required; no single fixed OEM code is inferred. |
| 7409 / 7411 BlinkProtocolContainer2 | Separate e_cmd field and nonempty check; eraseBlinkFaultCodes references adapter-send path. Do not map Blink generically to E/R or modern CAN. |

Pre/post selection and body selection thus correspond to different
operations; equal init does not determine equal E/R, and a pre/post
row alone must not count as a body. P73/global eligibility still
requires its own context. The static audit records exact local
method body hashes, whitelisted literal markers/field references and
decoded direct call targets, without outputting IL or manufacturer
command strings.

A narrow offline classifier is available for future authorized
readable Autocom rows. It identifies structurally recognizable E/R
body vs boundary (first token; second-token prefix), records the
selector of the first E body and mixed selectors, and marks malformed
rows separately. No reconstructed rows, TX, assignment or validation
of procedure availability. This is not a general Autocom export
format parser; row classification alone cannot validate context/Sim,
pre/post ordering, response rules or a physical ECU. Preserve raw
strings in the existing separate evidence comparator (#2061).

```sh
python tools/autocom_clear_dispatch_audit.py --dll /private/diagnosis.dll
# Optional user-authorized plaintext row JSON array only:
python tools/autocom_clear_dispatch_audit.py --dll /private/diagnosis.dll \
  --rows-json /private/authorized-normalized-rows.json
cd tools && python -m unittest test_autocom_clear_dispatch_audit
```

No new OEM E/R rows extracted from source files. No command execution,
real vehicle tests, app, transport, or authorization changes.
