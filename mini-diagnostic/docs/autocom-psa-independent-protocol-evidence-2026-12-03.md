# Independent CDP+ evidence — PSA Diagnostika, 2026-12-03

New repository discovered via GitHub repository search for DS150E:
https://github.com/panzut/psa-diagnostika/tree/e35bdfe7483918b67c30d3212adc595c42e79ec1 (commit 2026-11-23). GPL-3.0; no implementation copied.

Reviewed Vci.cs, VciTests.cs, Discovery.cs, CabinProbe.cs, README.md, CTI-ME.txt. The author describes local USB captures and practical testing on Lancia Phedra 2007 Bosch ABS 8.1. The wider UDS/KWP routes are simulation-tested, not validated on vehicles; Bluetooth is explicitly not supported in this project. This is separate evidence from smooker/obd Bluetooth experiment on Mitsubishi.

New interoperability observations:
- The two short 60b/60bc commands receive different acknowledgements in PSA captures than in the Mitsubishi research. Do not treat either response as universal.
- Long 66A configuration has an optional physical-route suffix in the PSA project; a reviewed cabin route differs from the default route. Physical pin selection is therefore a real profile dependency, not just 11/29-bit identifier selection.
- The captured USB setup uses 115200 8E1 with RTS/CTS and DTR off, unlike the other project's serial settings. Do not infer Bluetooth settings from USB.
- The PSA project describes a multi-step initialization including timing/receive-mode selection; full decimal byte ECU response envelope (distinct from the 97 parameter response family); explicit close acknowledgement followed by idle status confirmation. Merely closing RFCOMM is not equivalent to ending an ECU session.
- The documented KWP ABS response is count-bearing. An adapter acknowledgement must not be interpreted as a zero DTC list.
- No J1939/J1587 implementation or validated 29-bit truck profile in the examined files. No use of PSA route or commands on KamAZ. No private captures or code copied.

Search checks: GitHub repository searches DS150E, autocow, Autocom CDP, VCILink. Public code searches for 66A extended example, 1939 string and 60bc + J1939 returned only previously reviewed smooker/obd. Another indexed Delphi DS150E diagnostic-software repository could not be fetched via GitHub API (404); its indexed README points to DDT4All/ELM, not evidence of CDP+ compatibility. RP1210 search did not identify a documented CDP+ provider. Official Autocom hardware documentation confirms CLASSIC/CDP+ PC connection via USB/Bluetooth but does not publish truck command mapping: https://autocom.se/en/manual/hardware.

Next useful step: obtain exact truck read-only capture or vendor documentation with the physical route, request/response encoding and confirmed teardown. Contact the independent project author for publicly shareable interoperability documentation if owner authorizes outreach; no contact performed. No new live driver capability, no merge. This is new source evidence rather than another generic decoder.
