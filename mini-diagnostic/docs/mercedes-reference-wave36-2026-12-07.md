# Mercedes W36 — engine lubrication

19 existing exact MCM keys enriched: six pressure, ten level/parameterization, three temperature. Static readback matched all keys to MercedesMcmWisReference and checked supplement linkage. No inferred codes.

Source text reviewed:
- AR18.00-W-1250H / BE18.00-N-1001-01Q, 24.07.2020: BM963/964 OM470.9/471.9/473.9, oil 80–100 °C; 500 rpm 0.6 bar, 1100 rpm 1.8 bar, 1800 rpm 2.8 (470.9) or 3.3 (471.9/473.9). Pressure check at crankcase plug beside B604, OEM adapters referenced. Do not warm up an engine with suspected loss of lubrication.
- GF18.40-W-2010H / GF18.40-W-4117H, 20.07.2011: OM471.9 BM963 B604 under coolant pump, 5 V powered pressure transducer; B605 right side of oil pan, resistance-based level and NTC temperature, level measurement voltage applied every six seconds. No inferred pin or resistance curve.
- GF18.00-W-0001H / GF18.00-W-0001-01H: same scoped oil circuit and legend, pressure loss leads to power reduction. Actual diagram image not reviewed.
- GF18.10-W-4000H: same early OM471 pump at output end in oil pan; safety valve opens above 10 bar, not a pressure target.
- GF18.20-W-4100H / GF18.30-W-2020H: early OM471 oil/coolant module left side; thermostat bypass closes at 115 °C in source description, not a generic MCM warning threshold.
- GF07.08-W-4110H: MCM engine family context.
- OM936 AR18.00-W-1250MD appears in WIS index only; direct text unavailable, no numerical pressure values transferred.

Prior HEAD 897f983c9191f4312a696518959932e1646e80ef: reference-export and bench-firmware passed; demo job 146792965761 had one failed test out of 1055 at TruckBulletinCatalogTest.kt:25, stale expected total 12168. W28 added seven DCMD keys; revised strict total to 12175 on pinned main baseline, retained duplicate/source checks. Platform test gate also failed; no bypass. Two new JVM tests authored, not run locally, fresh exact-head CI required. No new DTC, active TX, publication, main/VPS/APK changes.
