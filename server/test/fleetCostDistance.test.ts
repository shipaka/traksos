import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareFleetCosts, type Evidence, type Period } from '../src/domain/fleetCostComparison.ts';
import { normalizeFleetCostByDistance, type VerifiedDistance } from '../src/domain/fleetCostDistance.ts';

const a:Period={from:'2026-10-01',toExclusive:'2026-10-08',actualCoverage:'complete',outstandingCoverage:'complete'};
const b:Period={...a,from:'2026-11-01',toExclusive:'2026-11-08'};
const distance=(patch:Partial<VerifiedDistance>={}):VerifiedDistance=>({
  payerId:'owner',vehicleId:'truck',from:a.from,toExclusive:a.toExclusive,coverage:'complete',metres:'2000',...patch
});
const report=(amount='123',first=a)=>{
  const evidence:Evidence[]=[{source:'ledger',operationId:'one',payerId:'owner',vehicleId:'truck',
    category:'repair',date:a.from,kind:'actual',amountKopecks:amount}];
  return compareFleetCosts({payerId:'owner',permittedVehicleIds:['truck','other'],periods:[first,b],evidence});
};
const run=(rows:VerifiedDistance[],amount='123',first=a)=>normalizeFleetCostByDistance('owner',report(amount,first),rows);
test('distance normalization uses exact signed arithmetic and explicit rounding',()=>{
  assert.equal(run([distance()]).periods[0].vehicles[0].actualKopecksPerKm,'62');
  assert.equal(run([distance()],'-123').periods[0].vehicles[0].actualKopecksPerKm,'-62');
  assert.equal(run([distance({metres:'1000'})],'9007199254740993').periods[0].vehicles[0].actualKopecksPerKm,'9007199254740993');
  assert.equal(run([distance()],'0').periods[0].vehicles[0].actualKopecksPerKm,'0');
});
test('unknown, zero or incomplete distance or money cannot become a rate',()=>{
  for(const rows of [[],[distance({metres:'0'})],[distance({coverage:'partial'})],
    [distance({coverage:'unavailable',metres:null})]]) {
    assert.equal(run(rows).periods[0].vehicles[0].actualKopecksPerKm,null);
  }
  assert.equal(run([distance()],'123',{...a,actualCoverage:'partial'}).periods[0].vehicles[0].actualKopecksPerKm,null);
});
test('exact periods and vehicle identity isolate rates; identical duplicates are harmless',()=>{
  const r=run([distance(),distance(),distance({from:b.from,toExclusive:b.toExclusive,metres:'5000'})]);
  assert.equal(r.periods[0].vehicles[0].actualKopecksPerKm,'62');
  assert.equal(r.periods[1].vehicles[0].actualKopecksPerKm,'0');
  assert.equal(r.periods[0].vehicles[1].actualKopecksPerKm,null);
  assert.equal(r.conflictingDistances,0);
});
test('conflicting evidence blocks only its slot; invalid scope fails closed',()=>{
  const r=run([distance(),distance({metres:'2001'}),distance({from:b.from,toExclusive:b.toExclusive})]);
  assert.equal(r.conflictingDistances,1);
  assert.equal(r.periods[0].vehicles[0].distanceMetres,null);
  assert.equal(r.periods[1].vehicles[0].actualKopecksPerKm,'0');
  for(const bad of [distance({payerId:'foreign'}),distance({vehicleId:'foreign'}),distance({from:'2026-10-02'}),
      distance({metres:2 as unknown as string}),distance({metres:'-1'}),null as unknown as VerifiedDistance]) {
    const invalid=run([distance(),bad]);
    assert.equal(invalid.rejectedRows,1);
    assert.equal(invalid.periods[0].vehicles[0].actualKopecksPerKm,null);
    assert.ok(!JSON.stringify(invalid).includes('foreign'));
  }
});
