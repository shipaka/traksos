import test from 'node:test';
import assert from 'node:assert/strict';
import { comparePreparedCandidates,preflightSitrakEdition,type PreparedPackage,type Inventory } from '../src/domain/sitrakCombinedPreflight.ts';
import { inspectIntake,type IntakeRow } from '../src/domain/sharedDtcIntake.ts';
const origin='SITRAK / МегаДата CC BY 4.0';
const source='https://github.com/STAS63-bit/sitrak-error-codes/blob/fdb0c0d9daf0643975b0ff62e0ff69ef9c07f742/error-codes.json';
const row=(n:number,ecu='BOSCH',code=String(n)+':3'):IntakeRow=>({protocol:'J1939',make:'SITRAK',ecu,variant:'UNSPECIFIED',code,description:'RU: Сигнал '+n,source,locator:'Row '+n+'; evidence',evidence:'candidate'});
const raw=(records:unknown[],aliases:unknown[]=[])=>JSON.stringify({schema:1,origin,records,aliases});
const a=row(1),b=row(2,'EBS','1:3'),c=row(3);
const expected={baseline:[a,b],additional:[c]};
const packs:PreparedPackage[]=[{lane:'baseline',raw:raw([a,b])},{lane:'additional',raw:raw([c])}];
const run=(p=packs,inventory:Inventory|null=null)=>comparePreparedCandidates(p,expected,inventory);
test('binds exact two-lane membership and keeps distinct ECU contexts',()=>{
 const r=run();assert.equal(r.totalRows,3);assert.equal(r.uniqueIdentities,3);assert.equal(r.aliases,0);
 assert.equal(r.inventoryStatus,'not_checked');assert.equal(r.applyAuthorized,false);assert.equal(r.publication,'not authorized');
 assert.match(r.packageSetSha256,/^[a-f0-9]{64}$/);assert.notEqual(r.packageSetSha256,run([...packs].reverse()).packageSetSha256);
});
test('rejects missing, duplicate, wrong lane and changed records',()=>{
 for(const p of [packs.slice(0,1),[...packs,packs[1]],[{...packs[0],lane:'additional' as const},packs[1]],
  [packs[0],{...packs[1],raw:raw([{...c,description:'different'}])}]])assert.throws(()=>run(p),/candidate|membership/);
});
test('rejects alias emission, hidden fields and normalized substitutions',()=>{
 assert.throws(()=>run([packs[0],{...packs[1],raw:raw([c],[{code:'P0100'}])}]),/Invalid prepared package/);
 for(const changed of [{...c,extra:1},{...c,code:'000003:03'}])
  assert.throws(()=>run([packs[0],{...packs[1],raw:raw([changed])}]),/Non-canonical input/);
});
test('reports pending conflicts and exact/legacy canonical overlaps, not authorization',()=>{
 const id=inspectIntake(packs[0].raw).unique[0][0];
 const inventory:Inventory={revision:'snapshot-1',staging:[
  {...a,id,review_state:'rejected'},
  {...a,id:'a'.repeat(64),description:'different',review_state:'pending'},
  {...b,id:'b'.repeat(64),review_state:'accepted'}],
  canonical:[{protocol:c.protocol,make:c.make,ecu:JSON.stringify([c.ecu,c.variant]),code:c.code},
  {protocol:b.protocol,make:b.make,ecu:b.ecu,code:b.code}]};
 const r=run(packs,inventory);
 assert.equal(r.inventoryStatus,'supplied_snapshot_not_live');assert.equal(r.overlapRows,3);assert.equal(r.applyAuthorized,false);
 assert.ok(r.overlaps[0].rejectedSameId&&r.overlaps[0].competing);assert.ok(r.overlaps[1].matchingOther&&r.overlaps[1].legacyCanonical);
 assert.ok(r.overlaps[2].exactCanonical);
});
test('rejects duplicate primary across expected lanes and verified evidence',()=>{
 assert.throws(()=>comparePreparedCandidates(packs,{baseline:[a,b],additional:[{...c,code:a.code}]},null),/overlapping/);
 assert.throws(()=>comparePreparedCandidates(packs,{baseline:[a,b],additional:[{...c,evidence:'verified'}]},null),/expected membership/);
});
test('pinned production edition wrapper rejects smaller fixtures',()=>{
 assert.throws(()=>preflightSitrakEdition(packs,expected,null),/edition counts/);
});
