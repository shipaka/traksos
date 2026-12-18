# MID 128 · brief historical engine handbook

Autocom 2010 R3, OBD Applications, printed/PDF pages 432 and 272. Volvo FH / Renault Premium DXi with verified model year 2009 only. The configurations are brief restatements for the reference UI; there is no portable profile identifier, connector, source data export, parameter value, or diagnostic command.

The Volvo SCR filter keeps D13A and D13C. The Renault DXi 11 filter keeps both documented cruise-control placements, without claiming distinct physical ECUs. Without a selected clue the UI lists all three rows. Exact family plus explicitly confirmed model year are required; changing to an unrelated model removes the panel, and model year must be reconfirmed when the supported family changes.

Acceptance on an isolated Android device: open the shared TechBase code reader offline with no adapter, enter Volvo/FH, expand MID 128, confirm MY2009, then switch between SCR and EGR. Compare the displayed counts (3 before filter, 2 for SCR, 1 for EGR). Repeat with Renault Premium DXi and DXi 11, expecting both placements. Change to FH4 or Kerax to prove the panel stays hidden outside its scope. Neither filter nor result is a diagnostic action or a way to open restricted content.
