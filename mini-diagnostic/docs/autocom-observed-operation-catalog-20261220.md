# Mini · Complete observed read/erase reference census (20 December 2026)

#447/#432. Actual original USBPcap captures; no live I/O, protected decoding,
new diagnostic command or authorization. All decoded list and erase pairs
are counted, including repeated lists not selected by the first-list audit.
The independent first-list and clear-interval auditors supply context flags;
a valid observed pair alone is not a complete session.

## Actual data

| Observed operation | Pairs | Valid response shape | Context-qualified reference | Distinct exact TX | Local recorded profiles |
|---|---:|---:|---:|---:|---:|
| Read | 20 | 20 | 19 | 9 | 9 |
| Erase | 7 | 7 | 7 | 7 | 7 |

13 first-list references and 7 independently linked post-erase references
overlap on one read, so the union contains 19 different read pairs.
The additional BS read in capture A (TX frame 69468, RX 69564) matches the
known request and observed count (1), but is not one of those independently
context-qualified references. Retain as PAIR_ONLY; no inferred opening
or authorization. Positive erase ACK and successful observed list do not
prove all classes of memory cleared. Six of seven have comparable before/
after lists per the prior independent audit.

| Local recorded block label | Read | Erase |
|---|---:|---:|
| BS | 4 | 1 |
| EAPU | 2 | 1 |
| FM | 2 | 1 |
| FR | 2 | 1 |
| GM | 3 | 1 |
| GS | 1 | 0 |
| INS | 1 | 0 |
| MR | 3 | 1 |
| SUSPENSION | 2 | 1 |

A zero means no such event in these source recordings, not unsupported.
No full OEM catalog key or trailer variant is identified from these
events. The actual private source CSV is 27 observed request/reply pairs,
not a replay or route recipe. It excludes setup commands and does not
publish raw vendor data in Git.

## Crosscheck and further resource naming audit

The fresh Mini-HD-855-index.csv (SHA256
`c85e4edc57329aa72401e8f5dfdc4f129c68f58d9671480ba36aeca345b91843`)
matches all 855 full HD keys, 1102 source rows and all section memberships.
All supplied candidate counts independently agree (name unique 455, name+
Sim unique 821, name+SystemId unique 481, full triple unique 855).
The 205 subset flags are counted, not assigned new meaning. Exact triple
selects a catalogue entry when declared in an actual source; it does not
establish an ECU identity or physical route. 38 trailer reference entries
validated separately. No passenger profiles imported.

Additional standard archive directory checks of the actual Protocol.dll:
DTC and OBD names are uppercase unpadded hexadecimal of 5–8 digits. No
direct shared filename IDs between the two archives. No filename matches
the archive entry's own standard ZIP CRC32. Comparing standard CRC32 of
the 627 distinct literal HD names with observed .acx/.acp filename
suffixes, literal/lower/upper case and UTF-8/UTF-16LE encodings gave
zero hits across 18 combinations. These are explicit naming hypotheses,
not protected content decoding. No claim that a mapping does not exist.

## Reproduce

```sh
python tools/autocom_observed_operation_catalog.py \
  --scan-zip /private/Mini-HD-Select.zip \
  --hd-queue /private/Mini-HD-clear-profile-queue.csv \
  --fresh-index /private/Mini-HD-855-index.csv \
  --trailer-matrix docs/trailer-module-coverage-matrix-2026-12-04.tsv \
  --capture-a /private/actros.pcap --capture-b /private/b.pcap \
  --profile-source app/src/main/java/ru/traksos/minidiagnostic/CdpActrosMp3RecordedReply.java
```

Local actual run used the existing recorded-profile source with SHA256
`2367c995d9ca9b401dad219980d1abdb03409f70e757b5d1911ce895de6f6ad4`.
Optionally add `--private-csv /private/output.csv` for the actual recorded
pairs only. Existing output is never overwritten. The default report
contains frame refs, hashes and aggregate counts without payloads.
9 focused synthetic tests; actual original captures separately validated.

No new confirmed full OEM R/E profile, no trailer variant promoted,
and no change to diagnostic execution. Actual configured Obd.log and
CommunicationHub.log are still missing as of this pass.
