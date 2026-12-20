# Clear commands — embedded resource source pass

Related #447, #432, #2070, #2073. This is a new source pass, not another
search of the visible CLR string heap. Input is the user's supplied
29 DLL files (19 distinct by SHA-256), plus the flight recorder demo
and the 2,912-profile active clear queue. No assemblies are executed;
only the manifest metadata and standard open GZIP/ZIP containers are read.

## Results

* 26/29 DLL filenames parsed as CLR; three filenames (two distinct
  native payloads: mbedLib and wcl2wbt) are not parsed as CLR.
* 97 ManifestResource records including duplicates.
* The resource directory of the six distinct Diagnostic/CommonSoftware
  assemblies is **byte-identical**, 5,593,752 bytes. The two resource
  names are GUIDs; their standard GZIP streams expand to a length
  prefix plus a native PE image. The prefix exactly matches the
  remaining length: 2,401,704 and 3,223,976 bytes, x86 and x64.
  Both have no CLR directory, and PE section names include
  .themida and .loadcon. Do not interpret these as plaintext OEM
  tables, invoke them, or attempt to defeat their protection.
* diagnosis.dll has 12 resource records, including 11 ordinary JAR
  containers (205 non-directory entries, none skipped) and a small
  IKVM metadata resource. JAR entries are metadata, configuration,
  libraries/native JNA support and other resources; no class files
  in these particular archived resources. The diagnosis.jar
  config.properties has two keys (module version and functional
  addressing), not E/R rows.
* Remaining readable resource entries include Bluetooth bitmap
  resources and an FTDI managed resource. The flight recorder demo
  (fr_demo.acfrs) is not recognized as a standard container by this
  bounded reader; a direct name/marker probe finds none.
* Across all recursively inspected standard containers and raw
  members: 203 unique payloads / 21,678,023 bytes, no exact catalog
  names (all 2,501 names checked) and no literal E/R markers from
  the existing source audit. Zero extracted rows, zero linked
  profiles, zero live authorization. This does not prove that the
  native/opaque data has no such information.

Other local observations: among the 13 Jet table-definition pages in
Scan.mdb, the visible column names for page 18 describe vehicle/model/
engine/part/system fields, page 323 describes the six-field profile
catalog. No plaintext E/R-column names were found in that narrow
UTF-16 name probe. It does not interpret all other data records.
51 Blink ACP members begin with the same four-byte header 0x160
(not GZIP/ZIP), genobd GenericOBD.acx with 0xa0; 4,723 plugs members
have the same 0x160 header. These are observations only, not a decoded
format. Seven SDF datasets have 4 KiB-aligned sizes, and the sampled
nonempty early data pages have byte entropy near 7.95 bits/byte.
This is compatible with opaque compressed or encrypted data, not
proof of the encoding or a usable access mechanism.

## Reproduce

```sh
python tools/autocom_clear_embedded_resources.py \
  --catalog /private/Mini-All-2912-active-clear-catalog.csv \
  --dll /private/autocom/*.dll /private/supplement/*.dll \
  --other /private/autocom/fr_demo.acfrs
cd tools && python -m unittest test_autocom_clear_embedded_resources
```

ManifestResource table bounds, mapped local resource directory and exact
length prefixes checked; linked external entries are not interpreted
as local. Bounded recursion, aggregate decoded bytes, size limits,
no encrypted ZIP members or extraction to member-specified paths.
Unique payloads counted by exact SHA-256. No raw resources, extracted
programs, protected material, vendor command rows or data from this audit
are committed. No change to app, permissions, or physical acceptance.
