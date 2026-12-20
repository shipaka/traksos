# Actros MP3: exact first-read sequence and closing evidence

Related #447, #432, #2074, #2077. Distinguish the existing recorded read
format, adapter readiness, a response of the selected block, and
completion. The tool is offline, reading only the two supplied USBPcap
files and the exact nine profiles from CdpActrosMp3RecordedReply.java.
Complements the other ignition/SPP timing research, no change to
live command lists or timeouts.

## Actual source results

13 first-list observations in the two original captures; 13 exact
matches to the nine read profiles (width, full request, known count,
same-device opening and target). 10 have the opening → one valid
busy adapter status → first list shape, but only 9 of those observations
are for the six existing selected address-read profiles; the tenth is
EAPU. 11 have a subsequent matching acknowledged close in the same scope;
only **2** have a close immediately after the first list, with no
intervening recorded pair. Do not equate a valid first list plus a
much later close with a replay-verified abbreviated driver sequence.

| Recorded profile | First lists | Opening/busy/first-list shape | Other address requests before first list | Later matching close | Immediate close |
|---|---:|---:|---|---:|---:|
| MR | 2 | 2 | 0 | 2 | 1 |
| BS | 2 | 2 | 0 | 2 | 0 |
| GS | 1 | 1 | 0 | 1 | 0 |
| FR | 1 | 1 | 0 | 1 | 0 |
| GM | 2 | 2 | 0 | 2 | 0 |
| INS | 1 | 1 | 0 | 1 | 1 |
| SUSPENSION | 1 | 0 | 3 | 1 | 0 |
| FM | 1 | 0 | 3 | 1 | 0 |
| EAPU | 2 | 1 | 0, 1 | 0 | 0 |

The two complete short recorded sessions are capture A MR
(open TX 55180, read TX 56072, close TX 62184) and B INS
(open 69084, read 69578, close 71132).
BS/GS/FR/GM have exact first-list evidence and subsequent confirmed
close but intervening operations; they are not new hardware approval.

Three profiles not in the existing address-read selection:

- SUSPENSION: B opening TX 88904 includes an additional non-padding
  opening argument, three other address requests before first list
  TX 89728. Subsequent close TX 113740 after 102 intervening pairs.
- FM: B opening TX 118690, three other address requests before first
  list TX 119520, later close TX 128384 after 28 intervening pairs.
- EAPU: B opening TX 161632, exact busy status and first list TX 162370;
  a further addressed request at TX 162478 obtains an intermediate
  response, then unassociated failure frame 164296. Second opening
  TX 165548 contains observable clear before first list TX 166162
  (no busy status between opening and list); a further request at TX
  166228 obtains intermediate response and then unassociated failure
  frame 167660. Neither scope is assigned a later close, even though
  close-like exchanges occur after the orphan. Do not include
  these in the selected-live profile set or synthesize missing
  preparation. The audit never exports the other addressed requests.

## Timing: evidence of a communication sequence, not ignition

For the nine first lists with the simple shape in the six existing
selected profiles:

| Interval | Observed range (ms) |
|---|---:|
| Opening reply completion → status command completion | 2570.739–3581.505 |
| Status reply completion → first list command completion | 14.583–49.438 |
| Opening reply completion → first list command completion | 2604.317–3641.081 |
| First list command completion → full list reply completion | 161.970–785.032 |

The FTDI reader timestamps the packet where a CR-delimited logical
line completed; references are the first packet of that line.
These are not electrical ignition timings, or direct Bluetooth
latency requirements. No timeout or delay is shortened from these
two captures. A positive opening is only the recorded adapter marker.
A valid positive status denotes adapter busy, not an ignition signal.
A well-formed list shows the observed selected-address response,
not the vehicle's ignition switch position or ECU identity. An
observed zero-count list is not proof every block is fault-free.
12/13 observations had an immediately preceding idle status before
opening (within the device's recorded sequence). The source contains
no synchronized independent physical ignition switch measurement.

The six selected profiles stay separate from the 2912 catalog keys.
No bridge from those full OEM keys to an approved live address or
clear procedure was established by this task.

## Reproduce

```sh
python tools/autocom_addressed_read_sequence_audit.py --capture-a /private/actros.pcap --capture-b /private/b.pcap --profile-source app/src/main/java/ru/traksos/minidiagnostic/CdpActrosMp3RecordedReply.java
cd tools && python -m unittest test_autocom_addressed_read_sequence_audit
```

The report exposes only labels, source SHA-256, frame references,
opening digests and evidence counts/times. Unknown or invalid first
list cannot be promoted by later matched reads; separate device/peer
state, unassociated replies and invalid status stop the scope.
No raw recorded requests or replies in Git, no physical ECU test,
new app behavior, K-Line switching or clear authorization. 15 new
synthetic tests; full local offline tools suite 583 passed (including
locally present previous #2078 tools).
