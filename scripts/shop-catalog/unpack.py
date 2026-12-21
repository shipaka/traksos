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
    'comparison': '9d9eddc5fce8dfb49c57272d26f35141bf5b001fcb09597deefa1c6c724280ff',
    'fit': '684dea62c74adaa60fff7f56866bf2f3751cb937b195d7a33ca35558361a2fb1',
    'part': '9fca82db6e0630921f13ee1cd1230223ae772cb865eb97cd420cb654af89f72c',
    'xref': '461760b49a458881e20bea402f17de7c1c776b456099fc67e91e11b602e618fd',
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
