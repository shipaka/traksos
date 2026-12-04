# J1939 standard parameter expansion

Status: implementation in branch, CI and physical vehicle validation pending. Builds on #544 offline report/export. No new active requests, live ECU support or manufacturer-specific limits.

Sources: https://canboat.github.io/canboat/canboat-j1939.html (field layouts; public reverse-engineered reference); https://dbcutility.com/blog/common-j1939-pgns-spns/ (cross-check); https://documentation.deif.com/r/ie-150-agc-150-engine-communication-4189341302-uk/generic-j1939/general/j1939-measurements (hours and fuel cross-reference, indexed excerpt); https://diaglana.com/codigos-averia/j1939/horas-distancias/ (distance layout); https://standards.theiteh.com/catalog/standards/cen/212f4f0d-d965-402c-84a8-55d582c1a6d2/en-15430-1-2007a1-2011 (unsigned valid range).

All offsets below are zero-based, multi-byte values little endian. Values = raw * scale + bias; pressure converted to bar where noted.

| PGN | SPN | Offset | Bytes | Scale | Bias | Unit |
|---|---|---|---|---|---|---|
|61444|512|1|1|1|-125|%|
|65263|98|2|1|0.4|0|%|
|65276|96|1|1|0.4|0|%|
|65276|38|6|1|0.4|0|%|
|65266|184|2|2|1/512|0|km/L|
|65271|168|4|2|0.05|0|V|
|65269|171|3|2|0.03125|-273|°C|
|65253|247|0|4|0.05|0|h|
|65253|249|4|4|1000|0|rev|
|65257|182|0|4|0.5|0|L|
|65257|250|4|4|0.5|0|L|
|65248|244|0|4|0.125|0|km|
|65248|245|4|4|0.125|0|km|
|65262|176|4|2|0.03125|-273|°C|
|65262|52|6|1|1|-40|°C|
|65262|1134|7|1|0.4|0|%|
|65272|127|3|1|0.16|0|bar|
|65272|124|1|1|0.4|0|%|
|65272|126|2|1|0.02|0|bar|

Four-byte raw values are decoded into Long, not signed Int; upper valid numeric boundary 0xFAFFFFFF, reserved/error/unavailable values omitted. Existing 8/16-bit limits preserved. Source address remains explicitly selected. Standard observed values do not prove ECU identity or vehicle condition. Counter resets and rollovers are not interpreted as consumption. Cross-check exact SAE/OEM revision before field claims. Existing CSV report inherited from parent branch. Tests cover layout uniqueness, unsigned range, reserved values and independent counters.
