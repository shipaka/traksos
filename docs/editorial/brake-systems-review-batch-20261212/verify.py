from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from xml.etree import ElementTree

root = Path(__file__).resolve().parents[3]
expected = [
  [
    "docs/editorial/zf-sbsp-12v-mm060125/README.md",
    "cd99ba2e2a6777aec0ed44f5f18e6a9dcd871c4a",
    1192
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125/index.tsv",
    "cea9427a5f9b6ebd12510d4b1e5741f2e2d9adec",
    1192
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125/lookup.svg",
    "2960c1ec28c0e27e78331946f07abe657c49f9e8",
    1192
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125/verify.py",
    "c37bd211b86b59961c0229e0103bd34d1001388c",
    1192
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part2/README.md",
    "6ec918869cd8e3a544a76b4ff6375b370ea83eb4",
    1197
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part2/index.tsv",
    "e9d2f8724cb7e33e5f8aea9a9c5247c97d61c4e5",
    1197
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part2/lookup.svg",
    "82981793457314ba06feff7983a2185a2b159451",
    1197
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part2/verify.py",
    "8107e71316cf2bfb84543b0400b8441fd9238297",
    1197
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part3/README.md",
    "e081b6eedd9753b33513a5d72595755cd255e2eb",
    1201
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part3/index.tsv",
    "b5c0986cf50d71d91a78d36febc6899a40122199",
    1201
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part3/lookup.svg",
    "70ff9d03c79d2810b7bd54c3cec70b46c7ce4849",
    1201
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part3/verify.py",
    "8587b381618a97adbd72775a50c1a4e4755e3b03",
    1201
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part4/README.md",
    "fb5392f4ece3f83cbf649e232cbe7d038bfa84bd",
    1203
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part4/index.tsv",
    "d9bc87b607460064ae8c2395ebeed3fd2b51d62e",
    1203
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part4/lookup.svg",
    "4209013a5f376e765648b7b5fef32c0bd4a3d1cb",
    1203
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part4/verify.py",
    "81aff07e5d66144b6986f4b10c4a6e9d2e30d8a8",
    1203
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part5/README.md",
    "a77e8e987ed839276aed890f83c1cb2a452fac6c",
    1208
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part5/index.tsv",
    "d8ed8af6ba09d49b2ba5f86d07a4d00c87963880",
    1208
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part5/lookup.svg",
    "aeac4a2a5014861a129fdb3cb0127e215759c6cb",
    1208
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part5/verify.py",
    "337bed714a623cdc2f12e94e147bad21a0b6cb18",
    1208
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part6/README.md",
    "a050278fb41c0261c01f2c97afedf5b4166646f3",
    1212
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part6/index.tsv",
    "180a392af4ad5167729093e8413d6909612b37ab",
    1212
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part6/lookup.svg",
    "21465716ecdc6234c9808744d49ac38f0dcfbb3a",
    1212
  ],
  [
    "docs/editorial/zf-sbsp-12v-mm060125-part6/verify.py",
    "384cadd33e6dde020326154e221fb8919f5d85a4",
    1212
  ],
  [
    "docs/editorial/zf-sbsp-search-acceptance/README.md",
    "9212850b7bb58f1e6137c7282409210e4a258302",
    1207
  ],
  [
    "docs/editorial/zf-sbsp-search-acceptance/coverage.tsv",
    "e64777f10a4804aaa788dd60472239102fb9b6ab",
    1207
  ],
  [
    "docs/editorial/zf-sbsp-search-acceptance/lookup-flow.svg",
    "ab9832068c10382bbc24d514e701e4ad16159f79",
    1207
  ],
  [
    "docs/editorial/zf-sbsp-search-acceptance/sources.tsv",
    "b6586481dafe95d75bf47cc62bcdaf0eb102302e",
    1207
  ],
  [
    "docs/editorial/zf-sbsp-search-acceptance/verify.py",
    "18467732b41a17ebc355cd100a9e0044f07af752",
    1207
  ],
  [
    "docs/editorial/knorr-g22-ports-20261212/README.md",
    "ce70ed1511716fbb954af04e365c3c2160326aa3",
    1263
  ],
  [
    "docs/editorial/knorr-g22-ports-20261212/connectors.svg",
    "678fbb8c2ec4ca0d7d2b6b64a42045d8870c0b33",
    1263
  ],
  [
    "docs/editorial/knorr-g22-ports-20261212/index.json",
    "1f2509af8a5a8e9aa5a250f012c9e6e96626bdb7",
    1263
  ],
  [
    "docs/editorial/knorr-g22-ports-20261212/ports.svg",
    "0cbefac32c0b6f44bb3fa5eda19965b7faa12173",
    1263
  ],
  [
    "docs/TECHBASE_BENDIX_TABS6_EDITION_CROSSWALK_20261212.md",
    "f2c8c10ea87899a562297e8145e642182de0bca6",
    1257
  ],
  [
    "docs/illustrations/bendix-advanced-edition-selector-20261212.svg",
    "a73c6a155a37ffaa34501dfb470a5dcd905b6f77",
    1257
  ],
  [
    "scripts/review-bendix-tabs6-editions-20261212.mjs",
    "510b12506d8b98a88be7eb5c64d3fc6f7731e779",
    1257
  ],
  [
    "docs/illustrations/knorr-td2077-navigation-20261211.svg",
    "ae3877221852ce2f8535c77802eb03e884fe6323",
    1079
  ],
  [
    "docs/techbase-editorial/knorr-td2077-locators-20261211.json",
    "b77e7f0c68915f7cb2f3050d9bb9edb659d7e115",
    1079
  ],
  [
    "docs/techbase-editorial/knorr-td2077-locators.test.mjs",
    "9d77983a257d40e72c2cfee066778dda55fdbc2c",
    1079
  ],
  [
    "docs/techbase-editorial/knorr-td2077.md",
    "1d5b71f74aed296ffdd63cb8f6f70db66813532f",
    1079
  ],
  [
    "docs/techbase-editorial/knorr-tebs4/README.md",
    "ea2c098389ff2c6c43152f3e4e1765464e7ea548",
    1089
  ],
  [
    "docs/techbase-editorial/knorr-tebs4/index.json",
    "3eb6b6e4ae9d2f34616cd4fbf2cb2de27a9ce510",
    1089
  ],
  [
    "docs/techbase-editorial/knorr-tebs4/index.py",
    "b85b5f3ad48ddfb51a30e529a0eb2f554a811ba2",
    1089
  ],
  [
    "docs/techbase-editorial/knorr-tebs4/map.svg",
    "711a3a1bd25b48ddb86dcce4ceb9116972b728ed",
    1089
  ],
  [
    "docs/techbase-editorial/knorr-tebs4/test_index.py",
    "f9c03f292891b1fbfd575eebb2793dec98954080",
    1089
  ],
  [
    "docs/research/bendix-air-dryer-ports-20261211/README.md",
    "3834b5beef0b2882011a75193b0a29824face7dc",
    1107
  ],
  [
    "docs/research/bendix-air-dryer-ports-20261211/ad-9.svg",
    "193397bca9ff6601cf1ced379bb1fa02897e3194",
    1107
  ],
  [
    "docs/research/bendix-air-dryer-ports-20261211/ad-is.svg",
    "0da1703ef3a9867534dcd063095ee510c22cdb55",
    1107
  ],
  [
    "docs/research/bendix-air-dryer-ports-20261211/cards.json",
    "13e4886f3bf969efcee03bfb9894d89fe95eed23",
    1107
  ],
  [
    "docs/research/bendix-air-dryer-ports-20261211/validate.py",
    "5694245dd39b2e98d7a68f4de35cf8f496d11c4a",
    1107
  ]
]
assert len(expected) == len({p for p, _, _ in expected}) == 50
assert len({n for _, _, n in expected}) == 12

def run(*args, cwd=root):
    subprocess.run([str(x) for x in args], cwd=cwd, check=True)

for path, sha, _ in expected:
    payload = (root / path).read_bytes()
    assert hashlib.sha1(f"blob {len(payload)}".encode()+b"\x00"+payload).hexdigest() == sha, path
    if path.endswith(".svg"):
        assert ElementTree.fromstring(payload).tag == "{http://www.w3.org/2000/svg}svg", path

def pick(n, suffix):
    return next(root / p for p, _, key in expected if key == n and p.endswith(suffix))

sources = [1192, 1197, 1201, 1203, 1208, 1212]
tables = [pick(n, "/index.tsv") for n in sources]
for i, n in enumerate(sources):
    run(sys.executable, "-B", pick(n, "/verify.py"), *tables[:i])
with tempfile.TemporaryDirectory() as work:
    for label, src in zip(["I","II","III","IV","V","VI"], tables):
        shutil.copyfile(src, Path(work) / (label + ".tsv"))
    run(sys.executable, "-B", pick(1207, "/verify.py"), work)

k = json.loads(pick(1263, "/index.json").read_text())
assert [len(k[v]) for v in ("variants","pneumatic","electrical","held")] == [9,10,33,6]
assert k["publication"]["vehicleApplicability"] is None
assert not k["publication"]["permissionsReviewed"] and not k["publication"]["deploy"]
run("node", pick(1257, ".mjs"))
run("node", "--test", pick(1079, ".test.mjs"))
kt = pick(1089, "/test_index.py")
run(sys.executable, "-B", "-m", "unittest", kt.name, cwd=kt.parent)
dryer = json.loads(pick(1107, "/cards.json").read_text())
assert dryer["status"] == "review-only" and not dryer["publishable"]
assert {c["family"] for c in dryer["cards"]} == {"AD-IS","AD-9"}
assert all(c["heater"][key] is None for c in dryer["cards"] for key in ("pinNumbers","wireColours","vehicleFuse"))
print("PASS: 50 exact source blobs, 12 structural review groups; PDF checks not run.")
