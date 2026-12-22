"""Verify and unpack the checked-in truck catalog into a new directory."""
import csv
import gzip
import hashlib
import json
from pathlib import Path
import sqlite3
import sys
import tempfile

from catalog import prepare

ROOT = Path(__file__).resolve().parent
DIGESTS = {
    'comparison': '54a10bbca4b66757a7cacaf01ca55b8132d67e0978f80da53c1ec1825651620f',
    'fit': '42b33e131b1d19773b594ef7928ccc2449abef5db6ef70662d4256b9d751fa91',
    'part': 'df8becb685d93bfa6106bf5e5b5d2f28a43125e6ba85b67e9fbad4550744b31d',
    'xref': '6b9df797bdef76db6a4998a6dfb0d2a27f2717614b24a65eb270a3db3c02849c',
}


EXPANDED = {
    'part': '9d7a0508b6f3f90f87783e26c93fb2633ee282a4976df10becf09729423f6ffb',
    'comparison': 'd8b5c41be2ca1402b1c9678dfca36469b62280b49a4ed003d8a377d392206f89',
}


def unpack(target):
    if target.exists():
        raise FileExistsError(target)
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=target.parent) as tmp:
        folder = Path(tmp)/'build'
        folder.mkdir()
        for table, digest in DIGESTS.items():
            checksum = hashlib.sha256()
            with gzip.open(ROOT/'data'/(table+'.csv.gz'), 'rb') as src, (folder/(table+'.csv')).open('wb') as out:
                while block := src.read(1048576):
                    checksum.update(block)
                    out.write(block)
            if checksum.hexdigest() != digest:
                raise ValueError(f'Checksum mismatch: {table}')
            if table in EXPANDED:
                delta = gzip.decompress((ROOT/'data'/('07-'+table+'.csv.gz')).read_bytes())
                checksum.update(delta)
                if checksum.hexdigest() != EXPANDED[table]:
                    raise ValueError(f'Increment checksum mismatch: {table}')
                with (folder/(table+'.csv')).open('ab') as out:
                    out.write(delta)
        if prepare(folder)[1] != json.loads((ROOT/'coverage.json').read_text(encoding='utf8')):
            raise ValueError('Coverage mismatch')
        db = sqlite3.connect(folder/'catalog.db')
        try:
            for table in DIGESTS:
                with (folder/(table+'.csv')).open(encoding='utf-8-sig', newline='') as f:
                    rows = csv.reader(f, delimiter=';')
                    cols = next(rows)
                    db.execute('create table '+table+' ('+', '.join(k+' text not null' for k in cols)+')')
                    db.executemany('insert into '+table+' values ('+','.join('?'*len(cols))+')', rows)
                    db.execute(f'create index {table}_sku on {table}(brand, article)')
            db.execute('create index fit_vehicle on fit(make, series, model, engine)')
            db.execute('create index cross_oe on xref(oe_brand, oe_number)')
            db.execute('create view sku as select brand,article from part union select brand,article from xref')
            db.commit()
        finally:
            db.close()
        folder.rename(target)


if __name__ == '__main__':
    unpack(Path(sys.argv[1]))
