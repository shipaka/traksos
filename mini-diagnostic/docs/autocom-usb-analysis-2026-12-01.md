# Offline CDP+ USB capture analyzer
Added to the Mercedes evidence PR. Sources: https://github.com/smooker/obd/blob/main/HOWTO.md and https://www.wireshark.org/docs/dfref/f/ftdi-ft.html ; protocol framing and field names, independently implemented. The publicly described capture is a passenger vehicle CAN session; K-line support is not demonstrated.

After recording a read-only diagnostic session using record_autocom_usb.py, open the PCAP locally in Wireshark. Identify the VCI USB bus and device, select the FTDI dissector if needed. The command-line tool only works when TShark dissects the explicit device as FTDI channel A:
python analyze_autocom_usb.py axor-mr.pcapng --bus 1 --device 25
Numbers are examples, not automatic detection. If no FTDI payload is decoded, do not treat it as an ECU failure; check dissection. The tool does not guess FTDI packet boundaries or strip modem headers from arbitrary URBs. Captures spanning a USB re-enumeration need separate segments.

Output: counts of complete TX/RX envelopes, command identifiers without arguments, incomplete/malformed frames, first RX timing after TX. This timing is not proof of request/response semantics. Reports always mark evidence_complete false. Raw payloads stay local. No USB/Bluetooth I/O, no replay, no identification or fault claims. Raw captures may contain personal data; do not upload them to public GitHub. Tests use synthetic data only. Actual Wireshark dissection, USB/Bluetooth parity and vehicle profiles remain unverified.
