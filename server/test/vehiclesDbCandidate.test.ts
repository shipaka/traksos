import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {convertPinnedVehiclesDb,readPinnedVehiclesDbCandidate} from '../src/ops/vehiclesDbCandidate.ts';
import {normalizeCatalog} from '../src/domain/vehicleReference.ts';

test('pinned licensed vehicle archive converts without inventing production years or trailer models',async()=>{
  const candidate=await readPinnedVehiclesDbCandidate();
  const normalized=normalizeCatalog(candidate);
  assert.equal(normalized.brandCount,659);
  assert.equal(normalized.modelCount,8460);
  const counts=Object.fromEntries(['passenger','truck','van','bus'].map(category=>[category,
    candidate.brands.filter(b=>b.category===category).reduce((sum,b)=>sum+b.models.length,0)]));
  assert.deepEqual(counts,{passenger:6000,truck:1213,van:809,bus:438});
  assert.ok(candidate.brands.every(b=>b.category!=='trailer'&&b.models.every(m=>m.yearFrom===null&&m.yearTo===null)));
  assert.equal(normalizeCatalog({...candidate,brands:[...candidate.brands].reverse()}).sha256,normalized.sha256);
  const attribution=await readFile(new URL('../data/vehiclesdb_ATTRIBUTION.md',import.meta.url),'utf8');
  const license=await readFile(new URL('../data/vehiclesdb_LICENSE.txt',import.meta.url),'utf8');
  assert.match(attribution,/Vehicle data by/);
  assert.match(attribution,/https:\/\/vehiclesdb\.com/);
  assert.match(license,/Attribution/i);
});
test('modified candidate bytes fail closed before staging',async()=>{
  const raw=await readFile(new URL('../data/vehiclesdb_2026_11_11.json',import.meta.url));
  assert.throws(()=>convertPinnedVehiclesDb(Buffer.concat([raw,Buffer.from(' ')])),/differs from reviewed archive/);
});
