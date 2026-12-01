import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePartsView,reviewSelection,type PartsGrant } from '../../web/src/screens/fleetDefectPartsView.ts';

function fixture(){
  const grant:PartsGrant={accountId:'mechanic',organizationId:'org',vehicleId:'car',sheetId:'sheet',
    revision:2,sessionEpoch:'session',generation:1,canRead:true,canRequestReview:true};
  const line={lineId:'l1',defectId:'d1',catalogPartId:'p1',article:'001',quantity:3,
    component:'Тормоза',state:'confirmed_for_planning'};
  const other={...line,lineId:'l2',state:'needs_mechanic_confirmation'};
  const group={skuId:'sku',demandRef:'ref',required:3,sourceLineIds:['l1'],status:'shortfall',
    remaining:3 as number|null,suggestedStock:1 as number|null,additionalShortfall:2 as number|null};
  const projection={sheetId:'sheet',revision:2,lines:[line,other]};
  const demand={sheetId:'sheet',revision:2,state:'partial',groups:[group],
    unlinkedLineIds:['l2'],reservationCreated:false,purchaseCreated:false};
  const envelope={grant:{...grant},receivedAt:100,projection,demand};
  return {grant,line,other,group,projection,demand,envelope,
    read:(now=200)=>decodePartsView(grant,envelope,now)};
}
test('E renders exact partial shared plan and preserves article leading zeros',()=>{
  const f=fixture(),v=f.read()!;
  assert.equal(v.lines[0].article,'001');assert.equal(v.groups[0].additionalShortfall,2);
  assert.deepEqual(v.unlinkedLineIds,['l2']);
});
test('E denies changed generation, session, vehicle, account or revision',()=>{
  const f=fixture();
  for(const delta of [{generation:2},{sessionEpoch:'other'},{vehicleId:'other'},{accountId:'other'},{revision:3}])
    assert.equal(decodePartsView({...f.grant,...delta},f.envelope,200),null);
  assert.equal(decodePartsView(null,f.envelope,200),null);
});
test('E denies expired or rollback clock snapshots',()=>{
  const f=fixture();assert.equal(f.read(30100),null);assert.equal(f.read(99),null);
  assert.equal(f.read(NaN),null);
});
test('E unknown quantities remain null and fake zero is rejected',()=>{
  const f=fixture();f.group.status='unknown';f.group.remaining=null;
  f.group.suggestedStock=null;f.group.additionalShortfall=null;
  assert.equal(f.read()!.groups[0].additionalShortfall,null);
  f.group.additionalShortfall=0;assert.equal(f.read(),null);
});
test('E rejects unconfirmed grouped line, incomplete partition and duplicate groups',()=>{
  const f=fixture();f.line.state='needs_compatibility';assert.equal(f.read(),null);
  const g=fixture();g.demand.unlinkedLineIds=[];assert.equal(g.read(),null);
  const h=fixture();h.demand.groups.push({...h.group});assert.equal(h.read(),null);
});
test('E rejects unexpected fields, wrong totals or claimed mutation',()=>{
  const f=fixture();f.group.required=4;assert.equal(f.read(),null);
  const g=fixture();g.demand.purchaseCreated=true;assert.equal(g.read(),null);
  const h=fixture();Object.assign(h.line,{reviewer:'private'});assert.equal(h.read(),null);
});
test('E review only opens explicit parent workflow for eligible unconfirmed line',()=>{
  const f=fixture(),v=f.read()!;
  assert.equal(reviewSelection(f.grant,v,'l1'),null);
  assert.equal(reviewSelection({...f.grant,canRequestReview:false},v,'l2'),null);
  assert.deepEqual(reviewSelection(f.grant,v,'l2')?.selection,
    {lineId:'l2',defectId:'d1',catalogPartId:'p1',article:'001',quantity:3});
});
