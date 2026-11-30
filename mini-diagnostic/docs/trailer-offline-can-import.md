# Trailer offline CAN import

The front ISO 7638 and direct service-port routes may now import an independently identified UDS/ISO-TP recording in normalized text, TrakSOS CAN records, or complete TrakSOS CAN windows. This is an offline parser of Classical CAN normal-addressing data, not an ISO 11992 decoder, a pinout, evidence of electrical compatibility, or permission to transmit. The side route retains K-line/complete PDU formats only. Unknown routes still cannot decode; truck J1939 formats remain excluded from trailer routes.

The user supplies response CAN IDs explicitly. Existing sequence, CRC, loss and timeout checks apply. No response is not a clean ECU. Unknown UDS records and NRCs retain their route and format in the local research queue and server schema; private report validation uses the same scope. Synthetic test vectors do not establish real vehicle support.

No changes to firmware, bus transmission, DTC clearing, electrical outputs, or the approved home screen. Real ISO 11992 conversion and each ECU profile still require bench evidence.
