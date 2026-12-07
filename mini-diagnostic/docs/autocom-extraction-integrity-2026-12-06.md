# Autocom extraction integrity, 2026-12-06

New offline tool review_autocom_extraction_integrity.py takes private output directories of extract_autocom_ftdi.py and extract_autocom_spp.py. Checks directional frame counts, extraction packet counts, known issue counters, ASCII bytes including CR versus payload size, and original evidence flags. Counts consistent is not proof of authenticity, absence of capture loss, same device or independent sessions. Missing/invalid bytes and framing issues are explicitly LIMITED_ASCII_EVIDENCE; internally inconsistent data is rejected. USB may preserve raw chunks; SPP extraction does not. No raw bytes or identities printed. No active commands or ECU access. Existing transcript comparator is unchanged.

Source cross-check: https://www.wireshark.org/docs/dfref/b/btsnoop.html distinguishes cumulative dropped packets; https://www.wireshark.org/docs/dfref/ identifies RFCOMM/SPP fields. https://github.com/smooker/obd/blob/main/HOWTO.md remains one experimental ASCII-over-FTDI example, not a universal truck profile. Extraction summary counts cannot certify that tshark observed all original traffic; capture loss may be invisible. Retain original capture privately.

Usage: python3 tools/review_autocom_extraction_integrity.py /private/usb /private/spp

Nine synthetic regression cases using the actual extraction functions. CI required; no physical verification. Independent of PR #560 and database changes. No APK changes.
