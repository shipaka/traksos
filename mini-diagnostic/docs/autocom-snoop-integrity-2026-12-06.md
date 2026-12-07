# Autocom Android HCI journal — route integrity audit, 2026-12-06

Sources: Bluetooth SIG Core v7.0 L2CAP signaling (identifier correlation and retransmission), https://www.bluetooth.com/wp-content/uploads/Files/Specification/HTML/Core_v7.0/out/en/host/logicallinkcontrol-andadaptationprotocol-l2cap--specification.html ; Wireshark BTSnoop container, https://github.com/wireshark/wireshark/blob/master/wiretap/btsnoop.c ; Android historical capture format, https://android.googlesource.com/platform/external/bluetooth/hcidump/+/refs/heads/main/src/hcidump.c ; CDP+ public research https://github.com/smooker/obd/blob/main/HOWTO.md.

Fix local count-only review: require request identifier, direction, handle and source CID to match connection response; permit pending then success; reject ambiguous mappings and reused identifiers with different CID. A change in dropped counter invalidates routes, as do malformed/fragmented ACL, reset and successful connection/disconnection events. New negotiations may be classified independently, with original capture marked incomplete when loss is known. A partial command can never join a later generation. RFCOMM data-control transitions separate generations conservatively. No addresses, raw packets or identifiers exported.

Limitations: no ACL reassembly, credit-bearing UIH decoding, verified CDP+ request/response semantics, hardware test or proof of capture completeness. A count is not an ECU fault or successful ECU read. No new active commands, firmware, clearing, or dependencies. Six new synthetic regression cases; CI required.

Independent from #558/#559. No APK or publication.
