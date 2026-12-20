# Mini · ISO 11992 trailer offline session evidence · 2026-12-20

Tracking: #447 / #432. This is a new evidence-review path, not a new truck
or trailer profile, VCI driver, Autocom command extraction or live test.
The existing ISO 11992 severity decoder accepts a caller's association flag;
the new tool checks the ordering and declared route of a normalized exchange
before invoking that decoder.

## Input and limits

`tools/autocom_iso11992_session_evidence.py` consumes one local JSON file,
schema version 1. No adapter, network, replay or command builder is used.

- `schema`: integer 1; `session_id`: opaque local label (ASCII alphanumeric,
  underscore, period or hyphen, 1–80 characters).
- `route`: `bus` (same label constraints), `request_can_id` and
  `response_can_id` (integers; supported reciprocal 29-bit physical mixed
  addressing only), `request_ae` and `response_ae` (integer bytes declared
  independently from the source recording, not assumed equal).
- `events`: 1–4096 ordered complete application PDUs. Each has integer
  `ref` (positive, strictly increasing source reference), integer
  `ms` (nondecreasing capture time), `bus`, `can_id`, `ae`,
  `extended` and `complete` (literal true), and `pdu` (1–255 bytes of
  contiguous hexadecimal). The input is a locally normalized recording
  segment, not arbitrary raw CAN frames. Do not select events from unrelated
  peers/sessions or omit intervening exchanges to manufacture a match.
- Optional `--max-reply-ms` is a review-only bound (1–10000 ms, default 5000)
  for each request through its final reply and each inter-event gap.
  It is not a transport timing prescription, adapter setting or ECU timeout.

Reciprocal CAN IDs and explicit directional AE prevent cross-route pairing
within the supplied input. They do **not** prove ECU identity, upstream
transport integrity, completeness, actual gateway routing or that the
declared capture came from a trailer. Only the supported normalized physical
mixed-address shape is considered. No functional-address broadcast,
multi-channel correlation, transport reconstruction, unknown service, or
session/security handling is implemented. An orphan, interleaved request,
wrong peer, bad echo, inconsistent timestamp, or excess gap rejects the
segment; no guessing or resynchronization. A missing final response remains
incomplete; a response-pending indication is not a positive final response.

## Evidence classes

ISO 11992 format 03 is established for candidate count/list observations
only by the matching positive count response, then the adjacent list.
Both filters, availability, count, record lengths, uniqueness and record
mask intersections must agree. Null/effectively unsupported filters are
not accepted as evidence of empty DTC memory. An individual detail is
correlated only to the same immediately preceding matched list (or an
unbroken chain of matching details); check code, functional unit, severity,
status and availability. Unsupported/no-record detail is not a zero-fault
report. The algorithm is deliberately narrower than all legitimate ECU
responses.

For supported single positive clear acknowledgements:

- ACK-only: a positive reply from the declared peer, with no assertion
  about changed memory or all faults removed.
- Filtered before/after candidate: adjacent valid count/list on both sides
  of an observed all-group clear, with the same effective filter and the
  same status availability. Report before/after counts, whether count
  decreased and whether the *observed filter* is empty afterward.
  A nonzero after-count remains nonzero. Empty after-count is not proof
  of no faults, a repaired braking system, or successful service operation.
  Other group shapes, nonadjacent pairs or changed filters remain ACK-only.

The report includes application exchange references, observed DTC records
from accepted list candidates, and a hash of the input file bytes (CLI).
It omits raw PDUs, local session identifiers and adapter transmit data;
keep the original capture and report private. All verification, profile
binding and live permission booleans are false. The tool supplies no
instructions to transmit a diagnostic request.

## Sources and verification

- ISO 11992-4:2023, scope and service tables:
  https://www.iso.org/standard/79622.html
  https://standards.iteh.ai/catalog/standards/iso/3bde17c8-9e8d-4e54-b575-397ac367a90b/iso-11992-4-2023
  (edition reference; the applicable protocol/application tables are also
  summarized by the existing per-project ISO 11992 research note).
- Existing project `autocom-iso11992-application-research-2026-12-04.md`
  and mixed-routing research; existing `autocom_iso11992_observation.py`.
- Public service field reference (UDS, count/list/detail response shapes):
  https://uds.readthedocs.io/en/stable/pages/knowledge_base/service.html

Test from tools directory: `python -m unittest -v test_autocom_iso11992_session_evidence`.
Synthetic fixtures only, including distinct directional AE, unrelated peer,
record filter mismatch, no effective filter, invalid read count/format,
orphan/unanswered/interleaved exchange, response pending, detail mismatch,
clear-only ACK, residual faults, before/after with changed filter and
invalid time/order. No hardware evidence is added; no change to the 855 HD
profiles, the 38 trailer module references, or any activation state.
