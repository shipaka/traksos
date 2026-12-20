# Clear procedure provider: distinguish declarations, stubs and cache consumers

Related #447, #432, #2059, #2061, #2070. Independent offline inspection of
the ten supplied managed DLLs. No assemblies are executed. This is a
metadata and direct-reference inventory, not decryption, procedure data,
or static proof of all runtime branch behavior.

## Results

The public CLR TypeRef, InterfaceImpl and MemberRef tables were parsed
for all ten files: 1,489 interface rows and 5,385 MemberRef rows.
35,075 of 35,130 method bodies parsed completely; the 55 others are
in three VCI DLLs. Only direct decoded calls and selected field
references are counted, not arbitrary matching bytes.

| Contract or consumer | Finding in the supplied files |
|---|---|
| CommonSoftware.Core.Contracts.IProtocolProvider | Six method declarations (including GetOBDProtocolData, GetProtocolDataFromZip); all without local bodies. No direct InterfaceImpl implementer found. |
| Diagnostic.Protocols.Interfaces.IEncryptedProtocolProvider | GetEncryptedProtocol declaration without local body. No direct InterfaceImpl implementer found. |
| autocom.temp.externals.ProtocolSource | Declaration without body in diagnosis.dll; DiagnosticProtocolSourceCallback declares this interface in Diagnostic.dll, but its getProtocolData body simply returns null. |
| autocom.domain.services.obd.scan.ScanInterfaceCallback | Declaration without body in diagnosis.dll; DiagnosticScanInterfaceCallback declares this interface in Diagnostic.dll, but its getProtocolData body simply returns null. RDWScanInterfaceCallback is an interface extending it, not a concrete provider. |
| Diagnostic.AdpCallbacks.getProtocolData | Also a direct null return. |
| System.getObdProtocolData | Reads the System.obdProtocolData field, not a standalone source reader. |
| ScanISS.getProtocolData | Reads protData and calls java.util.LinkedHashMap.get, not a standalone source reader. |

Exact two-instruction null returns were verified, not inferred from body
size. Other body kinds (no body, null throw, return-only, other) remain
distinct. No new readable E/R rows.

Eight actual direct calls in diagnosis.dll target the named provider
interfaces (MethodDef). In particular SupportedRunTimeOBDFunctions
.getIsiProtocolContainer calls ProtocolSource.getProtocolData; ScanISS
.compareProtocols / performTask and ScanSupport.getObdProtocol call
ScanInterfaceCallback.getProtocolData. This reinforces the earlier
finding that E/R consumers receive externally supplied protocol data.

Six distinct field-access edges refer to System.obdProtocolData and
ScanISS.protData. Nineteen selected method-reference edges show the
separate caches: ScanISS.compareProtocols references the protocol name,
callback, getData, refinement and HashMap.put; ScanISS.getProtocolData
references LinkedHashMap.get. System.setObdProtocolData is referenced by
ScanService.executeTask/removeFailedSystems/resolveConflicts. These
are direct static edges; the presence of a put call alone does not
prove a particular object or runtime value was stored.

## Limitations and next evidence

There is no direct concrete implementation of the two modern provider
contracts in the ten DLLs checked. The two legacy concrete callback
methods found return null. TypeSpec interfaces, unresolved MemberRef
owners, inherited/dynamic implementations and MethodSpec calls are
not resolved here; no claim that the installed application lacks a
real provider. There may be other modules in the complete installation.
Need the actual program/implementation module or authorized readable
procedure export, not another duplicate VCI capture. If available,
validate exact full profile keys, source rows, ordered E/R and context
through #2061. Actros clear remains independent positive recorded
evidence, not a mapping for other blocks.

```sh
python tools/autocom_clear_provider_contract.py /private/autocom/*.dll
cd tools && python -m unittest test_autocom_clear_provider_contract
```

No raw vendor protocol rows, IL, credentials or protected material
are committed. No new live commands or APK change. No physical
vehicle acceptance.
