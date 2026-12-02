import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {createDefectSheet,confirmDefectSheet} from '../src/domain/fleetDefectSheet.ts';
import {FleetDefectPartsSheetApproval} from '../src/services/fleetDefectPartsSheetApproval.ts';
function fixture(){
  const s={actorId:randomUUID(),ownerId:randomUUID(),organizationId:randomUUID(),vehicleId:randomUUID(),
    membershipId:randomUUID(),vehicleScopeId:randomUUID(),sheetId:randomUUID(),revision:2,canPlan:true as const};
  const h='a'.repeat(64),at='2026-12-01T10:00:00Z',access={...s,canEdit:true,canConfirm:true};
  const sheet=confirmDefectSheet(createDefectSheet(s.sheetId,{observedAt:at,outcome:'defects_recorded',
    defects:[{id:'d1',component:'Тормоза',description:'Износ'}]},access,at),1,'Осмотр',access,at);
  const selection={lineId:'l1',defectId:'d1',catalogPartId:'p1',article:'001',quantity:1};
  const c={requestId:randomUUID(),previousId:null as string|null,selection,action:'review' as 'review'|'withdraw'};
  const proof={...selection,ownerId:s.ownerId,vehicleId:s.vehicleId,sheetId:s.sheetId,revision:2,
    compatibility:'compatible' as const,compatibilityEvidenceId:'e1',mechanicConfirmation:{actorId:s.actorId,evidenceId:'m1'}};
  const state={snapshot:JSON.stringify(sheet),revision:2,head:null as null|{id:string;selection:typeof selection;has_review:boolean},
    allowed:true,valid:true,approved:true,changes:false,calls:0,version:'v1'};
  const q={async one(sql:string,p:unknown[]){
    if(sql.includes('fleet_defect_sheet_revisions')){
      assert.deepEqual(p,[s.organizationId,s.ownerId,s.vehicleId,s.sheetId]);
      return {revision:state.revision,snapshot_text:state.snapshot};
    }
    assert.deepEqual(p,[s.organizationId,s.ownerId,s.vehicleId,s.sheetId,2,selection.lineId]);
    return state.head;
  }} as unknown as Queryable;
  const service=new FleetDefectPartsSheetApproval({
    async authorize(){return state.allowed;},
    async approve(_q,_s,_h,request){state.calls++;
      if(state.changes)state.head={id:randomUUID(),selection,has_review:true};
      return state.approved?{approved:true,version:state.version,review:request.action==='withdraw'?null:proof}:null;},
    async revalidate(){return state.valid;},
  });
  return {s,h,c,proof,state,service,q,selection,sheet,approve:()=>service.approve(q,s,h,c)};
}
test('T current confirmed canonical sheet and trusted source produce scoped version',async()=>{
  const f=fixture(),a=await f.approve();assert.ok(a);assert.deepEqual(a.review,f.proof);
  f.state.version='v2';const b=await f.approve();assert.ok(b);assert.notEqual(a.version,b.version);
});
test('T stale or draft sheet and missing defect never reach provider',async()=>{
  const f=fixture();f.state.revision=3;assert.equal(await f.approve(),null);
  f.state.revision=2;f.state.snapshot=JSON.stringify({...f.sheet,status:'draft'});assert.equal(await f.approve(),null);
  f.state.snapshot=JSON.stringify(f.sheet);f.c.selection.defectId='missing';assert.equal(await f.approve(),null);
  assert.equal(f.state.calls,0);
});
test('T malformed or oversized source is unavailable',async()=>{
  const f=fixture();f.state.snapshot='x';assert.equal(await f.approve(),null);
  f.state.snapshot=' '.repeat(262145);assert.equal(await f.approve(),null);assert.equal(f.state.calls,0);
});
test('T current predecessor required and concurrent head change invalidates approval',async()=>{
  const f=fixture();f.state.head={id:randomUUID(),selection:f.selection,has_review:true};
  assert.equal(await f.approve(),null);assert.equal(f.state.calls,0);
  f.c.previousId=f.state.head.id;assert.ok(await f.approve());
  f.state.changes=true;assert.equal(await f.approve(),null);
});
test('T explicit withdrawal requires exact latest reviewed selection',async()=>{
  const f=fixture();f.c.action='withdraw';assert.equal(await f.approve(),null);
  f.state.head={id:randomUUID(),selection:{...f.selection,quantity:2},has_review:true};
  f.c.previousId=f.state.head.id;assert.equal(await f.approve(),null);
  f.state.head.selection={...f.selection};const result=await f.approve();assert.ok(result);assert.equal(result.review,null);
  f.state.head.has_review=false;assert.equal(await f.approve(),null);
});
test('T independent permission, proof and scope are mandatory',async()=>{
  const f=fixture();f.state.allowed=false;assert.equal(await f.approve(),null);
  f.state.allowed=true;f.state.approved=false;assert.equal(await f.approve(),null);
  f.state.approved=true;f.state.valid=false;assert.equal(await f.approve(),null);
  f.state.valid=true;f.proof.vehicleId=randomUUID();assert.equal(await f.approve(),null);
});
test('T revalidation requires current sheet and live independent evidence',async()=>{
  const f=fixture();assert.equal(await f.service.revalidate(f.q,f.s,f.proof),true);
  f.state.valid=false;assert.equal(await f.service.revalidate(f.q,f.s,f.proof),false);
  f.state.valid=true;f.state.revision=3;assert.equal(await f.service.revalidate(f.q,f.s,f.proof),false);
});
