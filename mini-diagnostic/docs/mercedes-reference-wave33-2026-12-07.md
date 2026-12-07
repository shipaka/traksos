# Mercedes W33 — engine cooling

Existing scoped DTCs enriched: 8 MCM fan, 3 MCM regulated coolant pump, 25 CPC radiator shutter codes; total 36. Static readback confirmed every key occurs in the relevant existing literal reference, and the engine-component supplement calls the new cooling helper. Three JVM regression tests added; not locally executed.

WIS text checked:
- GF20.40-W-2002H — electromagnetic viscous coupling, Y616 and Y616 b1; loss of actuation corresponds to maximum cooling for this design. Approximate thermal protection thresholds 2200/1850 engine rpm without/with step-up drive, not fan switch-on thresholds.
- GF07.08-W-4110H — MCM inputs and M7T regulated pump Y644.
- GF07.16-W-0003H — different pump designation Y631; preserve discrepancy and require exact engine/edition.
- GF07.16-W-2022MD, GF07.16-W-2021MDF — OM936 fan control in the stated editions.
- GF20.40-W-5010H / F — early A54/A55 LIN5 versus gen5 A54 LIN17 (ASAM LIN3), M7K required. Early converter nomenclature 24/14 V versus 12 V motor rating is retained, not a measured tolerance.
- BM963 WIS fan/cooling indexes — exact engine and M8A-dependent removal document references; no claim that inaccessible procedure text or tightening torques were reviewed.

No new DTC, live TX, direct power injection, unverified physical pins, universal VIN fitment, public import, APK or production change. New selector is a reference helper, not an independent UI. Exact-head CI required before integration.
