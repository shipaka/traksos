# Autocom: catalog → provider bridge and dependency inventory

Related #447, #432; continuation of the active 2912 profile inventory and
#2075/#2077. Offline analysis of ordinary CLR metadata only. It does not
invoke the assemblies, open protected data or generate diagnostic traffic.

## Catalog lookup contract, not an extracted catalog join

The following actual MethodDef/Param records (names, not reconstructed
signatures or input values) supply a more precise lead than service-byte
or protocol-name guessing. All 11 selected declarations have no local
method body. In particular the requested ECU address by itself is not
the declared lookup context.

| Assembly / interface (short name) | MethodDef RID | Method | Parameter names in sequence |
|---|---:|---|---|
| Diagnostic.Core.Services / IAutocomVehicleProvider | 209 | GetSystem | systemId |
| same | 214 | GetProtocolsBySystemId | partNr, systemIdHex |
| same | 221 | getInitSimInProtocol | selectedProtocol, systemId, isiInitIdentifiers |
| Diagnostic.Core.Services / IScanProvider | 338 | GetEngineCodes | modelNr, articleId |
| same | 339 | GetScanIsiIdentifiers | protocol, systemId, isiInitIdentifiers |
| CommonSoftware.Core / IProtocolProvider | 95 | ContainsOBDProtocol | s |
| same | 97 | GetAllFileNamesFromZip | type |
| same | 98 | GetOBDProtocolData | b, prot |
| same | 99 | GetProtocolDataFromZip | type, filename |
| same | 107 | GetParallelProtocolData | s |
| Diagnostic.Protocols / IEncryptedProtocolProvider | 232 | Exists | protocolName |

The exact parameter names are read from MethodDef.ParamList and Param
sequence numbers. They do not prove types, semantics of the short names,
or what any implementation returns. In particular do not equate physical
ECU address, a catalog SystemId or a part number without independent
evidence. The part number and SystemIdHex API and separate ISI lookup
supply an objective target for an authorized catalog export or the
missing vehicle/provider implementation.

No direct InterfaceImpl implementer of these four exact interfaces was
found among the successfully parsed supplied assemblies. Sixteen
interface references have unresolved TypeSpec targets; inherited,
indirect or dynamically registered providers are not ruled out.
The main application/host composition and its vehicle/product/data
implementation remain necessary evidence. No new full OEM profile is
bound (2912 pending); the seven recorded Actros clear events stay
independent.

## Module inventory: use actual metadata rather than file names

29 supplied DLL filenames yielded 19 unique SHA-256 files; 17 were parsed
as managed assemblies, two unique files could not be parsed by this reader.
Repeated filenames and duplicate copies do not increase the count. 113
AssemblyRef rows (not 113 independent libraries) classified:

| Match in parsed supplied files | Reference rows |
|---|---:|
| One exact name/version/culture match | 15 |
| Multiple exact name/version/culture matches | 3 |
| Name present, different version/culture | 3 |
| Not found among parsed inputs | 92 |

The last set contains 34 distinct simple names, including ordinary
runtime/framework libraries; not an installation-completeness or
failure diagnosis. The references are not evidence that a module
implements any provider. Signature/public-key identity, redirects,
external/native dependencies and runtime loading are not resolved here.

Examples of actual mismatches, relevant when collecting the matching
installation rather than combining copies:

| Requesting assembly | Dependency | Requested | Supplied |
|---|---|---|---|
| VCILink | VCILinkNET | 1.0.7088.18668 | 1.0.7277.29959 |
| VCILinkNET | VCICrypto | 1.0.7277.29660 | 1.0.7277.29996 |
| VCI_HW_native | EOL_HW | 1.0.7600.20815 | 1.0.7277.30067 |

Two different `wcl` binary hashes both declare 6.15.1.0, so three
references have multiple matching candidates. Do not select either
without the actual installation context. These mismatches do not establish
why a vehicle session failed; no driver or version substitution attempted.

For the next ordinary file inventory, the supplied diagnostic assemblies
refer to Unity 4.0.0.0 and System.IO.Abstractions 2.0.0.144; these names
were not found in the parsed inputs, and their direct TypeRef scopes
show infrastructure interfaces, not an identified source of erase rows.
The most useful missing evidence is the original installation's
application executable/module names and adjacent application
configuration/module list (exclude credentials/licensing material),
or a supported authorized readable export for the above catalog/scan
and protocol contracts. Do not infer the host's filename, download
random DLLs, invoke provider methods or use protected data.

## Reproduce

```sh
python tools/autocom_catalog_provider_bridge.py /private/autocom/*.dll /private/supplement/*.dll
cd tools && python -m unittest test_autocom_catalog_provider_bridge
```

The parser bounds metadata table geometry and row fields, validates direct
AssemblyRef scopes and ParamList order, skips nested TypeRef scopes instead
of guessing, and separates duplicate binaries, ambiguous name/version
matches and unparsed inputs. JSON reports public names/versions and input
hashes, no source code, protected material or command rows. 13 new unit tests
and full offline tools suite 568/568 locally. No application, BT, firmware,
K-line or live authorization changes. Hardware acceptance remains pending.
