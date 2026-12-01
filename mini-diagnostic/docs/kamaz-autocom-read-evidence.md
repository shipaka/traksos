# KamAZ engine / Autocom read-only integration

Status: Android SPP transport and isolated VCI metadata requests implemented; direct ECU traffic disabled. No vehicle compatibility claim.

## Reviewed public evidence

- https://github.com/smooker/obd/blob/main/ANALYSE.md — USB captures, including a Mitsubishi ASX session, not a KamAZ engine.
- https://github.com/smooker/obd/blob/main/HOWTO.md — limitations of USB text captures, incomplete cold-start exchange, relay risk, no demonstrated general-purpose client.

Observed VCI metadata has both bare-number and flag-prefixed variants; these are candidate observations only. USB syntax does not prove Bluetooth behavior. The public session includes calibration work and is not a suitable reference for a read-only truck implementation.

## Required first truck reference

1. Record the exact Autocom model and firmware, KamAZ model/year, engine/ECU label, diagnostic cable identity, and original software version. Do not record VIN, vehicle registration, personal information, or security credentials in the repository.
2. On a stationary vehicle with suitable workshop precautions, use the original supported Autocom software and the correct documented cable. Select the engine and read faults only; do not clear, calibrate, program or activate actuators.
3. A technician can capture the complete host-to-VCI and VCI-to-host exchange with an appropriate passive capture tool, starting before connection and ending after disconnect. USB and Bluetooth must be identified separately. Retain untruncated timing and direction. Keep raw captures privately and share only reviewed, sanitized technical excerpts.
4. Save the original tool's fault list separately as a reference. If standard SPN/FMI values are present, the existing KamAZ import screen can compare their interpretation. Absence of a response is not evidence that the engine is healthy.

## Enablement criteria

A reviewed profile must match the adapter, firmware, physical cable and ECU configuration; the session setup, channel selection, read-only request and teardown must be established, including transport errors. Test first on an isolated representative bench with electrical measurements. Do not copy a passenger-car initialization sequence or infer relay/pin behavior from an ASCII command name. Only then add a specific bounded read implementation; never expose arbitrary TX, replay of imported commands, automatic ECU scan, or DTC clearing in this stage. Compare real results with the supported original tool. Until that is done, keep the direct ECU read gate closed.

The stand-alone metadata probe is limited to an isolated powered CDP+ without an attached ECU or vehicle. It is not a substitute for this validation.
