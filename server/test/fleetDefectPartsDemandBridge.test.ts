import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { Queryable } from '../src/db/index.ts';
import { HttpError } from '../src/http/router.ts';
import type { DefectPartLine } from '../src/domain/fleetDefectPartsProjection.ts';
import { FleetDefectPartsDemandBridge, type DefectPartsDemandPolicy } from '../src/services/fleetDefectPartsDemandBridge.ts';

type Scope=Parameters<DefectPartsDemandPolicy['authorize']>[1];
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
function fixture(){
  const s:Scope={actorId:randomUUID(),ownerId:randomUUID(),vehicleId:randomUUID(),
    organizationId:randomUUID(),membershipId:randomUUID(),vehicleScopeId:randomUUID(),
    sheetId:randomUUID(),revision:2,canPlan:true};
  const item:DefectPartLine={lineId:'l1',defectId:'d1',catalogPartId:'p1',article:'001',
    quantity:3,component:'Узел',state:'confirmed_for_planning'};
  const other:DefectPartLine={...item,lineId:'l2',defectId:'d2',quantity:2};
  const p={sheetId:s.sheetId,revision:s.revision,lines:[item,other]};
  const links=p.lines.map(l=>({sourceLineId:l.lineId,sourceDefectId:l.defectId,
    sourceCatalogPartId:l.catalogPartId,canonicalLineId:randomUUID(),canonicalDefectId:randomUUID(),
    article:l.article,quantity:l.quantity}));
  const group={skuId:randomUUID(),demandRef:randomUUID(),required:5,links,complete:true,
    status:'shortfall',remaining:4,suggestedStock:1,additionalShortfall:2};
  const b={organizationId:s.organizationId,ownerId:s.ownerId,vehicleId:s.vehicleId,
    sourceSheetId:s.sheetId,sourceRevision:s.revision,canonicalSheetId:randomUUID(),
    canonicalVersion:4,bindingVersion:'binding1',planVersion:'plan1',current:true,complete:true,groups:[group]};
  const state={checks:0,reads:0,allowed:true,revoked:false,unavailable:false,changed:false};
  const q={} as Queryable;
  const policy:DefectPartsDemandPolicy={
    async authorize(tx,scope){assert.equal(tx,q);assert.equal(scope,s);
      state.checks++;return state.allowed&&!(state.revoked&&state.checks>1)},
    async readProjection(){return p},
    async readCanonical(){state.reads++;return state.unavailable?null:
      {...b,planVersion:state.changed&&state.reads>1?'plan2':b.planVersion}},
  };
  const bridge=new FleetDefectPartsDemandBridge(policy);
  return {s,item,other,p,b,group,links,state,run:()=>bridge.read(q,s)};
}
test('D returns only the exact existing shared demand, without new reservation or purchase',async()=>{
  const f=fixture(),r=await f.run();
  assert.equal(r.state,'linked');assert.deepEqual(r.unlinkedLineIds,[]);
  assert.deepEqual(r.groups,[{skuId:f.group.skuId,demandRef:f.group.demandRef,required:5,
    sourceLineIds:['l1','l2'],status:'shortfall',remaining:4,suggestedStock:1,additionalShortfall:2}]);
  assert.equal(r.reservationCreated,false);assert.equal(r.purchaseCreated,false);
  assert.equal(f.state.checks,2);assert.equal(f.state.reads,2);
});
test('D rejects foreign organization, owner or vehicle and wrong source revision',async()=>{
  for(const field of ['organizationId','ownerId','vehicleId','sourceSheetId'] as const){
    const f=fixture();f.b[field]=randomUUID();await assert.rejects(f.run(),status(403));
  }
  const f=fixture();f.b.sourceRevision=3;await assert.rejects(f.run(),status(403));
});
test('D missing canonical bridge remains unavailable; no fabricated stock zero',async()=>{
  const f=fixture();f.state.unavailable=true;const r=await f.run();
  assert.equal(r.state,'unavailable');assert.deepEqual(r.groups,[]);
  assert.deepEqual(r.unlinkedLineIds,['l1','l2']);
});
test('D incomplete aggregate or blocked demand hides allocation and shortage',async()=>{
  const f=fixture();f.b.complete=false;const r=await f.run();
  assert.equal(r.state,'partial');assert.equal(r.groups[0].remaining,null);
  assert.equal(r.groups[0].suggestedStock,null);assert.equal(r.groups[0].additionalShortfall,null);
  const g=fixture();g.group.status='predecessor_unreconciled';
  assert.equal((await g.run()).groups[0].additionalShortfall,null);
});
test('D rejects stale canonical revision, changed article, unconfirmed line or incomplete group',async()=>{
  const f=fixture();f.b.current=false;await assert.rejects(f.run(),status(409));
  const g=fixture();g.links[0].article='002';await assert.rejects(g.run(),status(409));
  const h=fixture();h.item.state='needs_mechanic_confirmation';await assert.rejects(h.run(),status(409));
  const i=fixture();i.links.pop();await assert.rejects(i.run(),status(409));
});
test('D rejects duplicate mappings and impossible shared plan quantities',async()=>{
  const f=fixture();f.links[1].canonicalLineId=f.links[0].canonicalLineId;await assert.rejects(f.run(),status(409));
  const g=fixture();g.b.groups.push({...g.group});await assert.rejects(g.run(),status(409));
  const h=fixture();h.group.additionalShortfall=5;await assert.rejects(h.run(),status(409));
});
test('D final snapshot or authorization change denies disclosure',async()=>{
  const f=fixture();f.state.changed=true;await assert.rejects(f.run(),status(409));
  const g=fixture();g.state.revoked=true;await assert.rejects(g.run(),status(403));
  const h=fixture();h.state.allowed=false;await assert.rejects(h.run(),status(403));
  assert.equal(h.state.reads,0);
});
