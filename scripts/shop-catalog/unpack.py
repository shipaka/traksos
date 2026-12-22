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
    'comparison': 'cc067e67b729b5c0358da15d7d5f8ba92679dc986ca8ba5ee4903dc7a27118c8',
    'fit': 'a8cd13ecadc17de5c2a1ee0006461764f4861f4553a041c8f82042e3fa261907',
    'part': 'b6b1db004ea0616ddcdba129047fa5138dfcbfa74a785c149784a31e81977233',
    'xref': '6b9df797bdef76db6a4998a6dfb0d2a27f2717614b24a65eb270a3db3c02849c',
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
