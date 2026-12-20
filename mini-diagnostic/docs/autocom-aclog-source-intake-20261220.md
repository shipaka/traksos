# Mini · Native ACL log candidate discovery (20 Dec 2026)

#447/#432. Actual new source `obddemo.acz`: normal ZIP, 52 directory
entries and 50 files. Only TRUCKS bodies inspected; no CARS/other body
reads. 12 exact numbered .aclog/.acp pairs, 24 distinct members, 102400
bytes. All begin with 0xa0 little endian and length mod 16 = 4;
entropy 7.767–7.984. No literal exact match for any of the 627 HD names
or five previously observed host marker prefixes. This is an opaque
format observation, NOT a proof of encryption primitive or procedure.
`obddemo(1).acz` is a byte-for-byte duplicate. No loose .aclog source was
supplied. All 855 HD full keys / 1102 source rows independently checked,
38 trailer reference modules retained separately. 0 additional exact
OEM read/erase binding, 0 verified variants.

CLR metadata (method names only): Diagnostic.Log.AclogService.SaveLog,
GetAcLogs; Diagnostic.Log.DemoAcLogService2.SaveLog;
Diagnostic.Core.Types.Diagnostic.AclogInfo.get_EncryptedLog and
set_EncryptedLog; Diagnostic.Core.Services.Interfaces.IPathService
get_DemoFolder, GetProgramDataFolder, GetDataFolder, GetTopDataFolder,
GetSourceDataFolder. These are not verified absolute paths or proof
of implementation behavior. Main executable metadata not parsed by
the existing bounded reader (unmapped/ambiguous RVA). No protected
data access attempted.

## Discovery

The existing Windows read-only locator Find-AutocomLogs.ps1 now
recognizes standalone .aclog alongside ordinary configured logs, adds
ProgramData itself and the explicit LocalAppData VirtualStore root.
This accommodates a differently named product directory. The old
bounds and no-reparse rule remain. It lists path, size, last modification
and candidate kind only. It never opens log content, starts Autocom,
changes config, copies or uploads files. Run it from its folder in
ordinary PowerShell if execution is allowed; if blocked, use Explorer
or the allowed manual search. Windows PowerShell execution is not
verified in the Linux workspace. Review candidate paths and vehicle
identifiers locally before sharing.

## Offline intake

```sh
python tools/autocom_aclog_intake.py \
  --scan-zip /private/Mini-HD-Select.zip \
  --hd-queue /private/Mini-HD-clear-profile-queue.csv \
  --trailer-matrix docs/trailer-module-coverage-matrix-2026-12-04.tsv \
  --demo-archive /private/obddemo.acz
```

Add explicit `--aclog /private/log.aclog` arguments for actually supplied
standalone candidates. Exact copies of any included demo member are
labelled MATCHES_DEMO_MEMBER, others UNKNOWN_NOT_DEMO_MATCHED. Neither
label proves real ECU provenance. Duplicate source bytes do not multiply
the count. Bounded ZIP accepts only numbered paired TRUCKS entries,
rejects missing pairs and unexpected truck paths. Catalog name and
host marker hits are leads. If a standalone unmatched file actually
matches readable ordinary log layouts, the prior parser returns counts
only. A filename or positive marker does not bind it to a precise HD full
key or trailer variant. No raw payloads or personal filename strings
emitted. No changes to Android, device transport, firmware or permissions.

Actual baseline: 1 unique demo archive, 12 pairs, 24 opaque members,
0 loose candidates. 10 focused synthetic tests; fixtures never counted
in the real run. Real source remains missing: no new authenticated
read/erase commands inferred from the demo archive.
