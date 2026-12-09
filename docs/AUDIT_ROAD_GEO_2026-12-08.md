# ROAD/GEO audit follow-up (432, comment 7530761207)

- ROAD-01/02: a nearby GPS fix is not arrival. Separately show reported delay.
- ROAD-03/04/06: show active waiting timer and work/wait split, explicit absent wait rate and rounding; no change to charge or status calculation.
- ROAD-05: return plan does not close the order or create another paid departure.
- GEO-01: conservative UI threshold >100 m, retain accuracy and require explicit address/point confirmation for approximate fixes. No change to server location schema. Physical Android / separate SOS paths and persistence of accuracy remain unverified.
- GEO-02/03/04: invalidate old point on address change, new request/failure, clear; generation fence rejects late callbacks; focus returns to address.
- GEO-05/06: permanent address labels and inline kilometer validation.
- ANDROID-01/02: same-window external native links, separate address search / route and manual copy. Actual geocoding, installed navigator and physical device behavior still require acceptance.
- Browser/pure regressions extended; CI required. No pricing, payment, permissions, stage transitions, production or release changes.
