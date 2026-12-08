# Mercedes W35 — air intake, boost and EGR

79 existing MCM diagnostic cards enriched: 36 air path and measurement, 8 turbocharger and boost regulator, 32 EGR, 3 turbocompound valve. All 79 literal identifiers were statically matched against the existing MCM reference tables and are mutually distinct. Two JVM tests added, not run locally.

Reviewed WIS HTML:
- GF09.40-W-4010H/4020H — OM470.9/471.9 BM963: turbo and Y636 location, PWM pneumatic regulation, up to 2.8 bar at the actuator (not boost pressure or a universal test target).
- GF09.40-W-4050H — BM963 M5Z: B610 inductive sensor, rotor speed measurement; no resistance, air gap or speed threshold inferred.
- GF14.20-W-3000H/2020H/4007H — OM470.9/471.9 BM963/964: EGR path, cooler placement, CAN-controlled brushless actuator, automatic end-position learning, cooling example approximately 650 to 170 degrees C (not an idle acceptance criterion).
- GF07.08-W-4110H — MCM engine family scope, B608/B617/B621 interaction, boost and engine brake.
- GF07.16-W-0003-02H — torque limitation on EGR-related failures and substitute values.

GF14.20-W-1004H detailed B621 page unavailable; Y630 dedicated document not verified, so these checks remain limited to confirmed component identification and VIN-specific procedure. No inferred B616/B608 interchange, no exact pins or original wiring images verified. No new DTC, active TX, forced calibration, publication, main or APK changes. Mandatory exact-head CI before integration.
