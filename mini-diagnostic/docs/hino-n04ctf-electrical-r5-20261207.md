# Hino N04C-TF R5 — selected electrical and workshop references

Refs #394 / #432. Separate from #678 chassis, #679 bulletin and #680 code research. Source Denso 00400058E, November 2003, [manual PDF](https://manuals.plus/m/33e97c5ffb7cabeab01ad1be73fd98989e2030a00e811a4e280d4cb6837f35de_optim.pdf), printed pp.34–37 (zero-based PDF 35–38), visually inspected. Exact scope: N04C-TF, 135-terminal ECU, not all Hino 300, and not automatically any later N04C. No source artwork or manual procedure reproduced. Rights approval and matching installed ECU remain outstanding.

[Machine-readable research cards](research-data/hino-n04ctf-electrical-r5-20261207.json) include 24 component/check cards, 47 numerical reference points, 36 distinct selected ECU terminal numbers, conditions and source page per record. These are engineering references, NOT independently verified malfunction thresholds, nor new DTC definitions. No claim that all connector pins are mapped. ECU terminal numbering is not the component-side connector numbering.

## Workshop application

- No-start/unstable idle: compare cranking speed and cylinder recognition before fuel system conclusions; compare both pressure channels with measured data. Do not disconnect pressurized rail components or intentionally raise rail pressure.
- Cold start/temperature plausibility: distinguish THIA, THA, THW and THF; use a known actual temperature and isolated resistance measurement, not live powered ohmmeter readings.
- Boost/airflow: check air duct integrity and data plausibility; reference points at given pressures/flows do not establish idle or boost targets.
- EGR and intake control: compare command and feedback; no active commands or forced actuator movement in Mini.
- Pedal and electrical supply: identify exact pedal option and ECU; use high-impedance approved measurement tools, never short reference circuits. The angle in the pedal rows is unusual in the printed table and must be checked against the exact revision before any acceptance criterion.
- For DTC mapping reconcile against #680 N04C-TF edition-specific code entries, not generic P codes. Do not assign early wiring to N04C-UT/WM or other 2007–2026 variants. J05/J08/E13C electrical references require independent exact manuals.

## Gate

Each record is publish=false and outside the import directory. Structural validation: unique IDs, 1–135 terminal range, finite values, conditions, page locators, nonpublication. No changes to runtime, shared DTC ingest, app, subscriptions, or production. Physical measurement, source rights review, ECU/vehicle matching, repair-card import parity and CI remain separate gates.
