"""Build the commercial-only exact lookup. Run with the shipped shop-data directory."""
import gzip
import hashlib
import json
from pathlib import Path
import sqlite3
import sys


def commercial_only(raw):
    db = sqlite3.connect(':memory:')
    db.deserialize(raw)
    db.execute("delete from makes where scope is not 'commercial_directory'")
    db.execute("delete from directory where not exists (select 1 from makes where id=make_id)")
    if not db.execute("select 1 from directory limit 1").fetchone():
        raise ValueError('empty commercial directory')
    db.commit()
    # Rebuild pages so removed records cannot remain in the shipped freelist.
    db.execute('vacuum')
    if db.execute('pragma integrity_check').fetchall() != [('ok',)]:
        raise ValueError('invalid commercial directory')
    return db.serialize()


def pack_reserve(dest, raw):
    data = commercial_only(raw)
    compressed = gzip.compress(data, compresslevel=5, mtime=0)
    chunks = [compressed[i:i+900000] for i in range(0, len(compressed), 900000)]
    for i, chunk in enumerate(chunks):
        (dest / f'reserve.{i}.gzpart').write_bytes(chunk)
    for path in dest.glob('reserve.*.gzpart'):
        index = path.name.split('.')[1]
        if index.isdigit() and int(index) >= len(chunks):
            path.unlink()
    return dict(count=len(chunks), sha=hashlib.sha256(data).hexdigest(), size=len(data))


if __name__ == '__main__':
    dest = Path(sys.argv[1])
    path = dest / 'manifest.json'
    manifest = json.loads(path.read_text())
    info = manifest['reserve']
    raw = gzip.decompress(b''.join((dest / f'reserve.{i}.gzpart').read_bytes() for i in range(info['count'])))
    if len(raw) != info['size'] or hashlib.sha256(raw).hexdigest() != info['sha']:
        raise ValueError('reserve checksum')
    manifest['reserve'] = pack_reserve(dest, raw)
    path.write_text(json.dumps(manifest, indent=2) + '\n')
