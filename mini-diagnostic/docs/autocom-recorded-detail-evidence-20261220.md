# Mini · read-detail observations from original Actros USBPcap

#447/#432. Distinct from the 27 operations enumerated in
autocom-observed-operation-catalog-20261220.md. Reprocessed both
original captures (not text export copies) without transmitting or
generating a diagnostic request.

## Actual source results

| Local recorded block label | Detail attempts | Matched echo and list status | Unconfirmed |
|---|---:|---:|---:|
| GM | 10 | 10 | 0 |
| SUSPENSION | 8 | 8 | 0 |
| FM | 5 | 5 | 0 |
| EAPU | 2 | 0 | 2 |
| Total | 25 | 23 | 2 |

These are separate SID 0x17 attempts to request the detail of a code
previously returned by an exact recorded 18/58 block list. They cover
18 distinct literal TX envelopes, 17 with confirmed echoes and
matching list status. Observed request forms: 15 short, 8 with
explicit length, 2 with an additional prefix. These forms are not
a general procedure, route or permission for an OEM full key.

12 confirmed detail pairs refer to an independently matched pre-erase
list, 6 to a post-erase list, 5 to neither. The association is to the
parent list frame, not proof of successful repair or clearance of a
particular fault. Clear before/after comparison itself is unchanged.

EAPU's two detail attempts (B TX 162478/RX 163070 and TX 166228/RX
166754) return an intermediate marker instead of full detail. Later
unassociated failures in each respective scope are not silently
assigned as valid replies. Never count them as confirmed details.

Including the earlier distinct 20 list and 7 erase pairs, these same
source recordings now have 52 separately indexed operation attempts:
50 have the earlier validated list/erase or new echo/status shape,
2 have no confirmed detail. These are counts of recorded operations,
not extra vehicles, ECU variants, exact full catalog bindings, or
successful live Bluetooth tests. No new exact 855-key profile binding
and no new general erase command is established.

## Reproduction and safeguards

```sh
python tools/autocom_recorded_detail_evidence.py \
  --capture-a /private/actros.pcap --capture-b /private/b.pcap \
  --profile-source app/src/main/java/ru/traksos/minidiagnostic/CdpActrosMp3RecordedReply.java
cd tools && python -m unittest test_autocom_recorded_detail_evidence
```

Per-device scope and peer, confirmed recorded opening, last exact
known 18/58 request and width/count, unique nonzero list identifiers,
detail request form, reply shape, requested identifier and exact list
status must agree. A clear, new opening, idle marker, peer/device change,
orphan, unclassified operation, failed echo or invalid list cannot
transfer old list evidence to later details. A matching ordinary
parameter read echo may preserve the list but is not parameter decoding.
Other 17/57 reply variants remain unclassified. Repeated attempts remain
separate. Before/after references come from the independent existing
clear index. No timestamp fields interpreted and no new erase authority.

Optional --private-csv exports the 25 original detail pairs and frame
references to a new private path (no overwrite, no setup commands or
replay). Default JSON excludes raw requests and replies. The 13 new
synthetic tests cover cross-device, echo/status, boundary, scope,
request layout, stale list, failure, duplicates, exports. Keep vehicle
records private, not in Git.

Actual report reproduced byte-for-byte with current main's profile source
(blob 178d3eb0005d2046fbe3355b03936687a03b6953), despite a newer Java
file revision: all nine parsed request declarations are identical.
Five Python module/fixture dependencies matched their current main blobs.
Local offline regression suite: 728 passed, excluding the existing
closed vehicle-catalog worklist test.
