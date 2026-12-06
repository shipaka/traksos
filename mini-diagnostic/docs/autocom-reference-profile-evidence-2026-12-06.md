# CDP+ reference profile evidence — 2026-12-06

Sources checked:
- https://autocom.se/en/manual/hardware — current official documentation calls the former CDP+ CLASSIC and describes CARS use. Do not equate current ICON/TRUCKS support with historical CDP+ or clone capabilities.
- https://autocom.se/en/manual/software — power and hardware configuration are prerequisites for USB/Bluetooth.
- https://github.com/smooker/obd/blob/main/HOWTO.md — independent experiment identifies one FTDI/STM32 unit as USB 0403:D6DA; not universal identification or verified truck compatibility.
- https://www.digikey.com/en/resources/datasheets/ftdi/ft232r — FT232R USB VID/PID stored in configurable EEPROM; descriptors do not authenticate the underlying hardware.
- https://docs.xn--80aajcuv3afm.xn--p1ai/reference/useful-articles/equipment-selection/diag-equipment/autocom-delphi-2pcb/ — seller-specific hardware variation reference, not electrical certification.

Reviewed existing USB identity/topology, discovery, route policy and previous hardware/stock protocol research. No new independently verified truck route or board schematic. Do not substitute similarly named adapters or transfer a passenger-car trace to a truck. No proprietary firmware/database extraction.

Added offline CdpReferenceProfileEvidence comparison for eight fields: PCB revision, firmware, transport, cable, physical route, ECU part and software, recorded protocol format. Exact matching is required and placeholders and unknown routes are rejected. Five separate capture quality declarations: initialization, complete associated reply, independent bus observation, reference diagnostic report comparison, teardown. All must be present for a matching recorded profile. These are caller assertions, not cryptographic or electrical verification. No approved profile is shipped. No UI/transport integration, no TX or live authorization. Use a stationary vehicle with approved hardware or isolated bench and known-good read-only reference operation.

Three regression test methods cover mismatched profile fields, missing identifiers, incompatible route/format and each quality declaration. Android CI not yet verified; physical board and field traces still needed.
