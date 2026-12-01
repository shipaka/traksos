# Truck reference expansion — Fuller Advantage and Scania EMS-S6

2026-12-01; stacked on #391. 122 unique family-qualified SPN/FMI pairs, 46 FC numbers, in [Eaton TRTS0980 July 2024-A](https://productinfo.serviceranger4.com/books/TRTS0980/lang/en-us/section/TS4080FaultIsolation). Exact row enumeration from the Fuller index; not a transfer of the UltraShift list. FC25 is not a fault; Gen2-only 5052 FMI 3/4 deferred; Fuller lacks the UltraShift splitter rows and explicitly includes FC74 SPN639 FMI12/13. Descriptions identify the FC-level subsystem, not the root cause.

138 preliminary literal EMS-S6 codes, expanded only from explicit inclusive ranges in [secondary source](https://www.truckfixdiagn.com/scania/scania-ems-s6/) (table EMS-S6 Fault code and Flash codes). Range members share the group-level meaning; 1100/1101 remain ambiguous; C600–C706 limited to 16L PDE as applicable; ES00 omitted as potentially mistranscribed; no conversion from flash code; no fault 0 omitted. Verify manufacturer publication and licensing before production distribution. Existing 8 Scania entries preserved.

Inventory: TruckVendorDtcCatalog 416 keys (from 294); TruckBulletinCatalog 198 keys (from 60). These are separate inventories, not a count of globally unique DTCs or tested vehicles.

No layout, firmware, live read, CAN TX or clear changes. Regression tests authored; CI required; no physical validation. Do not merge out of order (#390, #391, then this change).