# UDS status consistency

Trailer offline reports now show the same eight UDS status flags and supported-mask semantics as truck reports, including warning for unsupported set bits. The raw PDU must reparse to matching records and mask before detailed evidence is displayed. Negative responses use the common explanation, including pending NRC 78. No new active commands, DTC dictionaries or hardware compatibility. Three regression tests added; CI pending.
