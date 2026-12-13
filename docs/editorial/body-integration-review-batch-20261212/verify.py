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
    "docs/editorial/hyva-tipping-cylinder-identity-20261212/README.md",
    "6376fc003058571372d52698767bad3034475962",
    1346
  ],
  [
    "docs/editorial/hyva-tipping-cylinder-identity-20261212/index.json",
    "e00119d78e150cf985a2c20f43e92059efcbfda7",
    1346
  ],
  [
    "docs/editorial/hyva-tipping-cylinder-identity-20261212/routing.svg",
    "51b399d8cfa147e7e4e559909d4a2a86ccbe587b",
    1346
  ],
  [
    "docs/editorial/hyva-tipping-cylinder-identity-20261212/verify.mjs",
    "658d08da68a4c0bb714c96a4147919ec4d8791f4",
    1346
  ],
  [
    "docs/editorial/hyva-tipping-valve-tank-identity-20261212/README.md",
    "a6793a9a99b97ec50cbba4ab3934e529a5423ab3",
    1350
  ],
  [
    "docs/editorial/hyva-tipping-valve-tank-identity-20261212/index.json",
    "49d4782887a7cf4a076d588a3f0c6f45a8d06a7c",
    1350
  ],
  [
    "docs/editorial/hyva-tipping-valve-tank-identity-20261212/routing.svg",
    "c5e4e50bea54dd281e80bb74403eb4a43fd131ab",
    1350
  ],
  [
    "docs/editorial/hyva-tipping-valve-tank-identity-20261212/verify.mjs",
    "dc0be8bf99ea05720977f0d03d9a3fa6edbc24e1",
    1350
  ],
  [
    "docs/editorial/hyva-pto-pump-identity-20261212/README.md",
    "857c3c7e8bec7fd15469e824e986ac66f2c3ee43",
    1354
  ],
  [
    "docs/editorial/hyva-pto-pump-identity-20261212/hyva-pto-pumps-map.svg",
    "370cc5cd30ebe2b7468d352eda53b43416cc7bd9",
    1354
  ],
  [
    "docs/editorial/hyva-pto-pump-identity-20261212/index.json",
    "c513b01437acb6e0a11ee2a6c27aaf1744100c10",
    1354
  ],
  [
    "docs/editorial/hyva-pto-pump-identity-20261212/verify.mjs",
    "a0e85ac40455f7edaffe0a752f55a0908559da15",
    1354
  ],
  [
    "docs/editorial/hyva-controls-connections-20261212/README.md",
    "ec6fc5e8d28461d4a469d3228cb5130be5010083",
    1358
  ],
  [
    "docs/editorial/hyva-controls-connections-20261212/index.json",
    "c65f7ade7d070e4b5cc5dc6288b1573082353328",
    1358
  ],
  [
    "docs/editorial/hyva-controls-connections-20261212/routing.svg",
    "a4e223419e365953c33335770ef11d3b5ffe6a53",
    1358
  ],
  [
    "docs/editorial/hyva-controls-connections-20261212/verify.mjs",
    "2a4243d52e14b27a025d6b0099f480d1cbe98af7",
    1358
  ],
  [
    "docs/editorial/hyva-unified-review-index-20261212/README.md",
    "35fdc76d575334c357bab4f5647251536352d2a3",
    1361
  ],
  [
    "docs/editorial/hyva-unified-review-index-20261212/index.json",
    "38e740983b92f317cdff50c9187873cfc33c75b6",
    1361
  ],
  [
    "docs/editorial/hyva-unified-review-index-20261212/map.svg",
    "3e9f7b99c095c7f9fbae1a7fdf24e33a8637a1d3",
    1361
  ],
  [
    "docs/editorial/hyva-unified-review-index-20261212/verify.mjs",
    "4bff6612cdebaa2a3922769fabab8e2c646053b0",
    1361
  ],
  [
    "docs/editorial/volvo-vnl-na-body-builder-2024/README.md",
    "474d7cf507857af82bd9bf52cee2cdba4616d091",
    1218
  ],
  [
    "docs/editorial/volvo-vnl-na-body-builder-2024/index.tsv",
    "63ac842d5dc01a1b1038e867e9ba0c913a91d6eb",
    1218
  ],
  [
    "docs/editorial/volvo-vnl-na-body-builder-2024/variants.svg",
    "bf89fb1c152d98f96fd5474c22c0323123fc09ed",
    1218
  ],
  [
    "docs/editorial/volvo-vnl-na-body-builder-2024/verify.py",
    "9f24329faa34ae6949bec9791b5057d36c8dbb3b",
    1218
  ],
  [
    "docs/editorial/volvo-vnl-na-body-builder-2024/zones.svg",
    "8827d0badaaed17f350b1d40fd67419c43d5b5f0",
    1218
  ],
  [
    "docs/editorial/volvo-vnl-bodylink-edition-review-2025/README.md",
    "8cb76f7e956558bd9aa03cc8d50262d855bbc7c3",
    1229
  ],
  [
    "docs/editorial/volvo-vnl-bodylink-edition-review-2025/editions.svg",
    "6cbee9436a02d8168b070d211a3a3d1d9259e079",
    1229
  ],
  [
    "docs/editorial/volvo-vnl-bodylink-edition-review-2025/locators.tsv",
    "ae577fba4a5b9ceb2ac8e935548482122e9007a0",
    1229
  ],
  [
    "docs/editorial/volvo-vnl-bodylink-edition-review-2025/positions.tsv",
    "12aff4b88c2b8769c871da3f8364213fac9f1470",
    1229
  ],
  [
    "docs/editorial/volvo-vnl-bodylink-edition-review-2025/verify.mjs",
    "6711f188a6b779c1f83c8cbf5096bb5de61b1dfb",
    1229
  ],
  [
    "docs/editorial/volvo-vnl-na-electrical-location-2025/README.md",
    "3e03b623b472829f8617eacf7abd91d67a6eb467",
    1237
  ],
  [
    "docs/editorial/volvo-vnl-na-electrical-location-2025/index.tsv",
    "7398a59e87879263f994fe05d08273a1b6c923a9",
    1237
  ],
  [
    "docs/editorial/volvo-vnl-na-electrical-location-2025/verify.mjs",
    "e389d9344ed24c25de29db83b5869ee55205be79",
    1237
  ],
  [
    "docs/editorial/volvo-vnl-na-electrical-location-2025/zones.svg",
    "3d28b14de7ac3904cfd903f73afc171df187a788",
    1237
  ],
  [
    "docs/editorial/scania-gb-body-lighting/README.md",
    "a5ef1602cb24d2da77a1ecd0b003e403763f8118",
    1119
  ],
  [
    "docs/editorial/scania-gb-body-lighting/beacon.svg",
    "23dd8763914109bc24bc376329f0e27e3d2080f4",
    1119
  ],
  [
    "docs/editorial/scania-gb-body-lighting/c450.svg",
    "155b957bd8f381bceefe820174c9999a5058cbd7",
    1119
  ],
  [
    "docs/editorial/scania-gb-body-lighting/c489.svg",
    "a19004e9c2bec9ffe83f35674a4426acd291f2e0",
    1119
  ],
  [
    "docs/editorial/scania-gb-body-lighting/routes.json",
    "e3db683a75b3ef101f18b847ea3bdbcbc196017f",
    1119
  ],
  [
    "docs/editorial/scania-gb-body-lighting/tail.svg",
    "d0d93690d2d3aea518f17f9839e1262ab13dda66",
    1119
  ],
  [
    "docs/editorial/scania-gb-body-lighting/verify.py",
    "942f07465953d38f9737671c26fa1d002543a3eb",
    1119
  ],
  [
    "docs/editorial/freightliner-m2-epa2007-light/README.md",
    "c3a587e3f686330682705e53edab851ed12b11ef",
    1115
  ],
  [
    "docs/editorial/freightliner-m2-epa2007-light/cards.json",
    "63ccf33c4c6c34a1b7945cfed8f6a091124b587d",
    1115
  ],
  [
    "docs/editorial/freightliner-m2-epa2007-light/low.svg",
    "9f8597850b160e0f6d11b493ff4a167214d01400",
    1115
  ],
  [
    "docs/editorial/freightliner-m2-epa2007-light/pdm.svg",
    "e7639f651ad49b8bfa448ef0c5e2994c5c56f4ac",
    1115
  ],
  [
    "docs/editorial/freightliner-m2-epa2007-light/verify.py",
    "89870875b69b33b62f1fe6a4a75bdfe7be7accfc",
    1115
  ],
  [
    "docs/editorial/actros-trailer-connector-scope-20261212/README.md",
    "dde5048d7561acab21a3a2a23dc7e090da0ca717",
    1272
  ],
  [
    "docs/editorial/actros-trailer-connector-scope-20261212/actros-type-gate.svg",
    "755e83a9a1c964e3b80667bd8417e2a8f0d66000",
    1272
  ],
  [
    "docs/editorial/actros-trailer-connector-scope-20261212/index.json",
    "0c2e3a62aa78017d8bdc2e4c59921b0e1285229f",
    1272
  ],
  [
    "docs/editorial/actros-trailer-connector-scope-20261212/trailer-paths.svg",
    "65a6f052a5bc2257deee03f3a0a8695ffe8e5f01",
    1272
  ]
]
assert len(expected) == len({p for p, _, _ in expected}) == 50
assert len({n for _, _, n in expected}) == 11

def pick(n, suffix):
    return next(root / p for p, _, key in expected if key == n and p.endswith(suffix))

def run(*args):
    subprocess.run([str(x) for x in args], cwd=root, check=True)

svgs = 0
for path, sha, _ in expected:
    payload = (root / path).read_bytes()
    assert hashlib.sha1(f"blob {len(payload)}".encode()+b"\x00"+payload).hexdigest() == sha, path
    if path.endswith(".svg"):
        assert ElementTree.fromstring(payload).tag == "{http://www.w3.org/2000/svg}svg", path
        svgs += 1

for n in [1346, 1350, 1354, 1358, 1229, 1237]:
    run("node", pick(n, "/verify.mjs"))
for n in [1218, 1119, 1115]:
    run(sys.executable, "-B", pick(n, "/verify.py"))
with tempfile.TemporaryDirectory() as work:
    for n in [1346,1350,1354,1358]:
        shutil.copyfile(pick(n, "/index.json"), Path(work) / f"{n}.json")
    run("node", pick(1361, "/verify.mjs"), work)

card = json.loads(pick(1272, "/index.json").read_text())
assert card["status"] == "editorial_draft_only"
assert len(card["paths"]["branches"]) == 2
assert all(c["pinout"] is None for c in card["connectors"])
m = {x["id"]: x for x in card["connectors"]}
assert m["12098:2020"]["role"] != m["7638-1:2018"]["role"]
assert m["7638-1:2018"]["volts"] != m["7638-2:2018"]["volts"]
print(f"PASS: 50 exact source blobs, 11 structural review groups, {svgs} SVG files.")
