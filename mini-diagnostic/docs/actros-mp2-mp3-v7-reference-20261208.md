# Actros MP2/MP3, 2012 — v7 failure vs OEM success (08.12.2026)

Owner reports the original PC Autocom reads the same Actros successfully. The two v7 support archives show a CDP+ reporting 3201, 17 J1939 initializations returning exact `*!\r`, no `*2`, no subsequent DM1 request. This is now a confirmed software interoperability gap, not evidence that the vehicle cannot be diagnosed. Whether the exact same physical VCI, cable, transport and ignition state were used has not been independently recorded.

The DaimlerChrysler training manual 14.11.2002, printed p.40 / PDF p.48, visibly identifies the MP2 930–934 X13 16-pin socket, K-line at 7, MR at 9 (signal type not stated), supply at 8/16 and grounds 4/5. Pins 6/14 are unassigned in that edition. Source: https://manuals-free.com/uploads/files/2021-10/1634888434_mercedes-benz-actros-mp-ii-service-manual.pdf#page=48 . This is not a VIN-specific MY2012 MP3 map and does not authorize switching CDP relays. Existing reference catalogue already distinguishes MP2, MP3 partial GM and 963/964 gateway.

## Implemented
- Separate VCI identity/reset/init/DM1 read states. Exact `!` is not a Bluetooth timeout or zero DTC; close ACK and transport failure are independent.
- Journal events J1939_STAGE_* and J1939_ALL_INIT_REJECTED; no generic Iveco pin hint for an unidentified truck.
- Existing KWP reference entry clearly labelled; do not activate unverified routes or eOBD mode switching.
- `tools/export_autocom_reference.py`: preserves selected FTDI payload chunks with timestamps/directions and raw binary bytes in a private local JSONL; no replay, no hardware access, no publication. Requires tshark with FTDI dissection; raw pcapng remains authoritative and USB evidence does not itself prove SPP compatibility.

## One useful comparator capture, not a repeat of v7
Use existing `tools/record_autocom_session.cmd` on a Windows computer with Python and Wireshark/USBPcap. On the stationary Actros, select the USB bus attached to the VCI and capture one successful manufacturer-specific read of MR or FR from before connect to after disconnect. Read faults only; do not clear, code, or actuate. Keep other devices off the captured bus. If the original used Bluetooth instead of USB, identify that fact; the USB recorder cannot capture SPP.
Select the exact FTDI device/bus from that pcapng, then run:
```
python export_autocom_reference.py read-session.pcapng --bus <bus> --device <device> --output actros-reference.jsonl
```
Keep raw capture and export private: may contain VIN, serial and other vehicle data. Confirm chassis series/connector, VCI firmware, cable, selected ECU, result. Preserve actual TX, RX, split chunks, timing, protocol selection and teardown. No need to recapture failed v7 scans.

## Remaining release gate (#447)
Recover the actual VCI initialization/ECU address, read and close commands from this successful OEM session. Correlate with stock firmware 3201 static evidence, validate physical line and ECU profile, bind read-only transport to KwpReadSession (or other matching native protocol), compare DTC with original Autocom on the same stationary vehicle, then approve. No guessed K-line pin, flash image switch, blanket replay, or claim of real diagnosis before these steps. The new exporter and UI changes are not a live Mercedes driver. No APK/deployment in this change.
