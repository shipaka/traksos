# CDP+ offline static inventory — 2026-12-07

P0 #447: prepare analysis of lawfully supplied original firmware and library copies while owner locates files. No device I/O, no bootloader, no flashing, no bypass of access controls. Do not commit supplied firmware, DLLs, keys or generated inventories. Work on private local copies only.

```sh
node mini-diagnostic/tools/autocom_static_inventory.mjs --self-test
node mini-diagnostic/tools/autocom_static_inventory.mjs --hex 'OBD_VCI+.hex' > private-obd-inventory.json
node mini-diagnostic/tools/autocom_static_inventory.mjs --raw VCILinkNET.dll > private-vci-inventory.json
```

Intel HEX records 00–05, checksum/count, EOF, sparse address continuity and overlap checks, with strict conservative rejection of boundary-crossing records. Source for record semantics: https://www.keil.com/support/docs/1584/default.htm and https://onlinedocs.microchip.com/oxy/GUID-C3F66E96-7CDD-47A0-9AB7-9068BADB46C0-en-US-4/GUID-DF9E479D-6BA8-49E3-A2A5-997BBA49D34D.html . Input bounds 16 MiB HEX text, 4 MiB decoded/raw. ASCII and UTF16LE both phases, max 1024 findings, max 32 aligned little-endian 32-bit literal matches per finding for HEX only. Raw DLL addresses are file offsets, not PE virtual addresses. SHA-256 identifies exact source file. Do not interpret literal matches as actual CPU cross-references; disassembly and validation are separate, and dynamically assembled strings may be missed. Never assume a string is an accepted command or a correct relay route.

Executed 12 synthetic checks in a JS isolate on exact core functions before upload, including checksum, EOF, overlap, sparse gap, extended addressing, little-endian pointer, odd UTF16LE offset, bounded output. Node CLI and full CI not yet verified. No original firmware/library bytes available, so zero real command findings from this tool so far.

Next: inventory supplied OBD_VCI+.hex/eOBD_VCI+.hex and VCILinkNET.dll/VCI_HW_native.dll separately with exact hashes; follow up on 66A, 609, J1939, J1587, J1708 and route/teardown handlers, compare to prior public static strings. Validate on matching hardware using a reference read-only trace before enabling live ECU read. No APK or app runtime modifications; P0 remains open.
