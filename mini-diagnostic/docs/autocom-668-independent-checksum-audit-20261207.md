# CDP+ 668 cross-source audit (2026-12-07)
Offline research; not a replay recipe. No changes to Android transport or command allowlist.

## Sources
A: https://github.com/smooker/obd/blob/main/ANALYSE.md — reported 2026-04-14 binary USB capture, ASX 4N13.
B: https://carmasters.org/topic/1095-%D1%80%D0%B5%D0%BC%D0%BE%D0%BD%D1%82-%D0%B8-%D0%B2%D0%BE%D1%81%D1%81%D1%82%D0%B0%D0%BD%D0%BE%D0%B2%D0%BB%D0%B5%D0%BD%D0%B8%D0%B5-autocom/page/107/ — indexed search excerpt of repair technician's test command. Full page not accessible in this run; firmware, reply, vehicle and exact whitespace unverified.
The forum excerpt is independent corroboration of command shape, not independent proof of ECU responses.

## Comparison
Both examples share 668, index 0, rate token 500, three-digit identifier fields, and eight apparent payload bytes. Candidate TX/RX fields differ (A 7E0/7E8; B 76E/76D); additional three-digit field A 01C, B 76E. Last two tokens A 1A/87, B 10/92. These may be checksums, configuration or timing, not established. The B suffix also appears in A's 609 examples, which is an additional reason to avoid asserting CRC semantics.

## Reproducible bounded hypothesis test
Two textual examples were normalized by removing an apparent display space in B before the 080 token. Split off last two hex tokens as hypothetical 16-bit target, retaining body ending in 080. For each sample evaluated:
- CRC-16/ARC, MODBUS, USB, XMODEM, IBM-3740 (CCITT-FALSE), GENIBUS, KERMIT, IBM-SDLC (X25);
- ASCII body starting at character 0, 1, or 5 (star included, star excluded, or command prefix excluded);
- underscore, space, or no separator;
- suffix none, underscore, CR, underscore+CR, LF, CRLF;
- output order big/little endian.
8 x 3 x 3 x 6 x 2 = 864 trials per sample, 1728 in total; zero matches for either sample. This excludes only these chosen ASCII encodings and standard CRC models under the assumed trailer split. It does NOT disprove a CRC, binary-token encoding, other parameters or trailer interpretation. No inferred CRC algorithm is enabled.

## Additional evidence requirements
Preserve original bytes including CR and NUL, source/destination direction, adapter firmware, full command boundaries, USB status stripping provenance, and known accepted/rejected response. Obtain several complete independent 668 captures with one controlled variable differing at a time; compare to recorded bus-side frame before promoting any parameter semantics. Separate 606/608/609 families; do not pool CRC hypotheses across them without evidence. No hardware transmissions or ECU reads performed.

## Status
Source A is a third-party reported capture, not our verified hardware. Source B is a search excerpt only. ReCAN ISUZU data remains bus-side only. This document does not establish a working J1939 or K-line Autocom command.
