# Autocom — distinguish hardware test from ECU self-test; metadata capture review

04.12.2026. Follow-up to merged PR 473; no live I/O.

## Source evidence

- https://github.com/smooker/obd/blob/main/ANALYSE.md, retrieved blob dac6dba9838e595f840d238fc774d6e42d4bd52c, lines 378–387 lists 918A–F and matching OK strings, FAIL strings for A/B/C/F. This does not identify the function of any test or prove execution, response format across firmware, or the absence of other FAIL strings.
- https://autocom.se/en/manual/software describes Hardware configuration Test as checking connection to VCI via the selected COM port. https://autocom.se/en/manual/functions explicitly describes the separate vehicle Self test as activation/loading of ECU-selected components followed by reading fault codes. These functions must not be conflated. The latter is not a passive diagnostic operation.
- https://www.delphiautoparts.com/en-gb/diagnostics-test-equipment/pass-thru-diagnostics/how-to-tell-you-have-an-authentic-delphi-technologies-diagnostic-tool describes external authenticity indicators and warns of differing hardware capabilities. These are screening clues, not authenticated identity or universal board capability.
- https://www.elektroda.com/rtvforum/topic3073450.html describes a VCI passing connection/hardware tests yet not communicating with vehicle. https://www.tlemcen-electronic.com/forum/outils-and-diag/outils-de-diagnostique/autocom-delphi-actia-bosch-spc-brainbee-autel/79181-vci-ds150e-paration-et-utilisation.html reports different CAN and K-line behavior on a faulty unit. These are secondary individual reports, not a mapping of A–F.
- Search for exact 918A/918B returned https://www.forum-mercedes.com/img/members/21001/AAA.pdf ; extracted text identifies these as vehicle DTCs in a passenger-car report rather than VCI test commands. PDF visual verification unavailable, excluded from implementation and DTC corpus. Do not mix namespaces.
- No verified hardware function mapping for A–F found. No commands sent, no firmware readout, update, reverse-engineered relay activation or automotive ECU activation.

## Actual implementation

tools/autocom_metadata_transcript.py connects the previous metadata-shape audit to validated frames from compare_autocom_transcripts.load (private JSONL produced by FTDI/SPP extractor). Strict metadata-only excerpt, exactly alternating single TX/RX, no overlap, missing/extra reply, unknown request or reply outside caller-defined time window. Reject entire ambiguous excerpt rather than resync and guess. Default 2200 ms is a local policy, not manufacturer timing. Pairing is positional and cannot prove authenticity, no dropped frames, or matching physical device. No raw fields exported. It cannot map test strings to capability or allow active diagnostics.

Local verification: five new unit tests plus seven existing metadata shape tests run with unittest, 12/12 passed. Exact local blob hashes for new code dd83f9f6d6978f0746d22b240638b9f15fc9651e and tests 98ba9d84bbbf1239923dc688de7c66f987f23bcf. Existing metadata helper/test hashes 935745cd17b0cd4a17d8d5f4dbd4ad615fdda4ec and 0775d454ffcb4e15fade23d11aefbe98d0065857. Local tests cover parsed-frame review, not CLI integration, tshark, actual USB/Bluetooth captures or hardware. Full CI still required.

PR 473 verified closed/merged with 75 commits. Follow-up branch research/autocom-metadata-followup-20261204 remains separate. No changes to main in this stage. Next useful evidence is an actual authorized stationary bench recording of official hardware connection test, with paired USB/BT captures and separately observed physical outputs if qualified; no guessed relay or self-test commands.
