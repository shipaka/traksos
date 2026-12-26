# Thermo King ADVANCER · EMEA, Rev. E

Isolated reference leaf. Not registered in the catalog or diagnostic routes. Claim #116 comment 8095029950. Source: official public EMEA operator manual **TK 61738-2-OP-EN Rev. E, December 2023**. [OEM publication](https://www.emea-user-manuals.thermoking.com/content/dam/tk-emea-usermanuals/pdf/Trailer/Operators/TK_61738-2-OP-EN_A-Series_Single_Multi-Temp_Systems_Rev.E.12-2023_LR.pdf/_jcr_content/renditions/original#page=1). Printed pages coincide with PDF page references. The title and pp.22–23 establish A-360, A-400, A-500, A-500 Whisper Pro, A-500 Spectrum scope; model-specific and optional equipment distinctions remain explicit. No claim for Russian-market configuration, chassis fitment or production-year coverage. No buses, diagnostic keys, error-code mapping, Mini routes, parts, pinout, live compatibility, firmware, or operations/testing procedures. Only selective facts and original conceptual map language; no source tables, photographs, drawings, original passage, or PDF copied into repo. Manufacturer instructions and qualified service remain authoritative.

## Source matrix

All rows use the edition above; identifier prefix `thermoking-advancer-emea-reve-`. Page links are recorded for direct verification. The material contains descriptive, not executable, checks; observations do not establish fault causes.

| Leaf suffix | Page(s) | Scope and fact |
|---|---|---|
| spectrum-zones | 22–23 | A-500 Spectrum only; one or two remote evaporators in addition to head unit. |
| energy-domains | 24 | 12/48 V electrical domains and CMG distinct; no supply points. |
| coolant-elc | 24 | ELC marking and conditional service interval; conventional fluid contamination alters interval. |
| emi3000 | 25 | EMI3000 package only, hours/calendar threshold and inspections. |
| etv | 25 | Capacity and thermal/pressure regulation, no causal fault inference. |
| service-log | 27 | Events, alarms and compartment temperatures. |
| compliance-log | 27 | Optional independent sensors, different from service log. |
| report-channels | 27 | Native file export/other channels are OEM-only, not Mini compatibility. |
| defrost | 27–28 | Time/demand automatic modes, no forced actuation. |
| automatic-start | 30 | Buzzer warns of automatic engine start. |
| coolant-sensors | 30 | Separate level and temperature observations. |
| oil-sensors | 30 | Separate oil level and pressure behavior. |
| pressure-protection | 30 | Discharge high-pressure protection distinct from receiver relief. |
| standby-cmg | 30 | Overload context in electric standby, not extrapolated to diesel. |
| pdm-variant | 30–31 | Single/multi variants differ in protection; no fuse table or pin mapping extracted. |
| return-air | 44–45 | Return-air sensor default vs setpoint; configurable. |
| auto-switch | 47 | Enabled option is not actual electric operation. |
| cycle-null | 52 | Engine may stop while temperature remains monitored; autostart risk. |
| display-dim | 57 | Blank HMI may be display state. |
| system-summary | 60 | Native model/software identification, no copied example ID. |
| info-check | 64–65 | Info separate from Check, potential functional reduction. |
| shutdown-categories | 65–67 | Temporary prevent shutdown vs persistent shutdown, same red icon; no clearing or restart procedure. |

## Integration hold

No import into `techbase.ts` or folder registry, no ACL changes. Recheck duplicate coverage, registration visibility, scope by variant, actual server/SSR and browser catalog fixture before publication. Source copyright retained by manufacturer. Knorr restricted manuals were excluded; no cross-manufacturer extrapolation.
