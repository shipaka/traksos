# USB OTG bench report and unambiguous endpoints
The opening gate now requires exactly one interface containing one bulk-IN and one bulk-OUT endpoint, matching the existing passive probe. Multiple candidates are rejected rather than appearing ready in the UI.
The user can copy an isolated bench report without USB serial number, device path, VIN, or payloads. Includes VID/PID, numeric interface shapes, and most recent open/passive receive status. Useful for comparing real devices and identifying failures. No new permission, control transfer, write, or connection to vehicle is enabled.
Reference: https://github.com/smooker/obd/blob/main/HOWTO.md — public FTDI identification and warning about unverified relay routing; no confirmed cold-init or K-line sequence. Direct MR/FR and KamAZ reading remains unverified.
Prior PR head dbec77c: demo and bench-firmware checks passed; unrelated web screenshots check failed at client.tsx:565, test job pending. New tests are added but not yet run.
