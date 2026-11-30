# Offline identity catalog bridge

The correlated UDS identity trace now uses both the existing exact ECU part catalog and the existing trailer family catalog. No new hardware facts or diagnostic signatures are asserted. An exact part reference retains the listed role and source; a family/base-number match remains a separate hint. Shared WABCO/VIE numbers and shared Haldex generations remain ambiguous. Knorr suffixes do not prove a specific variant. Manual part lookup also exposes the separate trailer family catalog.

Only an unambiguous correlated F187 response is considered; printable uppercase ASCII without inferred padding or malformed separators is required for the trace bridge. Other DIDs do not trigger catalog matching. Unknown values remain unknown; the existing manual research journal is available. No manufacturer identification, DTC interpretation, wiring, live read or clear is authorized by a catalog match. Actual Tepsee-specific evidence is still missing.
