import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';
import {createDefectSheet,confirmDefectSheet} from '../src/domain/fleetDefectSheet.ts';
import type {DefectOrganizationAuthorizer,DefectOrganizationGrant} from '../src/services/fleetOrganizationDefectRead.ts';
import type {DefectPartReview,DefectPartSelection} from '../src/domain/fleetDefectPartsProjection.ts';
import {FleetDefectPartsHttpProvider,type DefectPartsProviderAuthority} from '../src/services/fleetDefectPartsHttpProvider.ts';

const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
function fixture(){
  const actor:AuthUser={id:randomUUID(),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
  const t={organizationId:randomUUID(),vehicleId:randomUUID(),sheetId:randomUUID(),revision:2};
  const grant:DefectOrganizationGrant={actorId:actor.id,organizationId:t.organizationId,vehicleId:t.vehicleId,
    legacyOwnerId:randomUUID(),membershipId:randomUUID(),vehicleScopeId:randomUUID(),canReadDefectSheets:true};
  const access={actorId:actor.id,ownerId:grant.legacyOwnerId,vehicleId:t.vehicleId,canEdit:true,canConfirm:true};
  const at='2026-12-01T10:00:00Z';
  const sheet=confirmDefectSheet(createDefectSheet(t.sheetId,{observedAt:at,outcome:'defects_recorded',
    defects:[{id:'d1',component:'Узел',description:'Дефект'}]},access,at),1,'Осмотр',access,at);
  const item:DefectPartSelection={lineId:'l1',defectId:'d1',catalogPartId:'p1',article:'001',quantity:1};
  const proof:DefectPartReview={...item,ownerId:grant.legacyOwnerId,vehicleId:t.vehicleId,sheetId:t.sheetId,
    revision:2,compatibility:'compatible',compatibilityEvidenceId:'e1',mechanicConfirmation:{actorId:actor.id,evidenceId:'m1'}};
  const state={transactions:0,depth:0,version:'v1',allowed:true,canReview:true,canonicalCalls:0,
    changed:false,readDenied:false,receiptDenied:false,inserts:0};
  const bearer='a'.repeat(43),read={expectedRevision:2,selections:[item]};
  const write={expectedRevision:2,requestId:randomUUID(),previousId:null,intentId:randomUUID(),selection:item};
  type Row={id:string;request_id:string;request_hash:string;previous_id:string|null;selection:DefectPartSelection;review:DefectPartReview|null;created_at:string};
  const rows:Row[]=[];
  const q={
    async one(sql:string,p:unknown[]){
      assert.equal(state.depth,1);
      if(sql.includes('fleet_defect_sheet_revisions'))return {revision:2,snapshot:sheet};
      if(sql.startsWith('insert')){
        const row={id:p[0] as string,request_id:p[8] as string,request_hash:p[9] as string,
          previous_id:p[10] as string|null,selection:p[12] as DefectPartSelection,review:p[13] as DefectPartReview|null,created_at:at};
        rows.push(row);state.inserts++;state.version='v2';return {id:row.id};
      }
      if(sql.includes('request_id=$7'))return rows.find(r=>r.request_id===p[6])??null;
      return rows.at(-1)??null;
    },
    async query(sql:string,p:unknown[]){
      assert.equal(state.depth,1);
      if(sql.includes('distinct on'))return rows.slice(-1);
      if(sql.includes('e.request_id=$7'))return rows.filter(r=>r.request_id===p[6]);
      return rows;
    },
  } as unknown as Queryable;
  const authorizer:DefectOrganizationAuthorizer={
    async withAccess(req,fn){assert.equal(req.actor.id,actor.id);assert.equal(state.depth,0);
      state.transactions++;state.depth++;
      try{return await fn(q,grant)}finally{state.depth--;}
    }
  };
  const authority:DefectPartsProviderAuthority={
    async check(tx,s,token,op){
      assert.equal(tx,q);assert.equal(state.depth,1);assert.equal(s.ownerId,grant.legacyOwnerId);
      assert.equal(s.membershipId,grant.membershipId);
      if(token!==bearer||!state.allowed||op==='read'&&state.readDenied||op==='receipt'&&state.receiptDenied)return null;
      return {version:state.version,canRequestReview:state.canReview};
    },
    evidence(){
      return {async authorize(){return state.allowed},async resolve(){return {approved:true,review:proof}},
        async revalidate(){return true}};
    },
    async canonicalDemand(tx){assert.equal(tx,q);state.canonicalCalls++;
      if(state.changed)state.version='changed';return null;},
  };
  const provider=new FleetDefectPartsHttpProvider(authorizer,authority);
  return {actor,t,grant,state,bearer,read,write,rows,provider,
    preview:()=>provider.read(actor,bearer,t,read),
    append:()=>provider.append(actor,bearer,t,write),
    history:()=>provider.receipts(actor,bearer,t,{expectedRevision:2,requestId:write.requestId})};
}
test('J composes actual B/C/D under one outer authorization; no stock invention',async()=>{
  const f=fixture(),v=await f.preview();
  assert.equal(f.state.transactions,1);assert.equal(f.state.canonicalCalls,2);
  assert.equal(v.projection.lines[0].state,'needs_compatibility');
  assert.equal(v.demand.state,'unavailable');assert.equal(v.demand.purchaseCreated,false);
  assert.equal(await f.provider.canDisclose(f.actor,f.bearer,f.t,v.fence,'read'),true);
  assert.equal(f.state.transactions,2);
});
test('J append and exact replay use C, then history uses H without new writes',async()=>{
  const f=fixture(),a=await f.append(),b=await f.append(),h=await f.history();
  assert.equal(f.state.inserts,1);assert.equal(a.eventId,b.eventId);assert.equal(b.replayed,true);
  assert.equal(h.items[0].eventId,a.eventId);assert.equal(f.state.transactions,3);
  assert.equal((await f.preview()).projection.lines[0].state,'confirmed_for_planning');
});
test('J technical read grant alone does not permit operations',async()=>{
  const f=fixture();f.state.allowed=false;
  await assert.rejects(f.preview(),status(403));await assert.rejects(f.append(),status(403));
  await assert.rejects(f.history(),status(403));assert.equal(f.state.inserts,0);
});
test('J append and historical receipt privileges are separate',async()=>{
  const f=fixture();f.state.canReview=false;f.state.receiptDenied=true;
  assert.equal((await f.preview()).canRequestReview,false);
  await assert.rejects(f.append(),status(403));await assert.rejects(f.history(),status(403));
  assert.equal(f.state.inserts,0);
});
test('J changing authority version mid-read blocks combined snapshot',async()=>{
  const f=fixture();f.state.changed=true;await assert.rejects(f.preview(),status(403));
});
test('J postcommit fence changes with version, operation, scope or session',async()=>{
  const f=fixture(),v=await f.preview();
  assert.equal(await f.provider.canDisclose(f.actor,f.bearer,f.t,v.fence,'receipt'),false);
  assert.equal(await f.provider.canDisclose(f.actor,f.bearer,{...f.t,revision:3},v.fence,'read'),false);
  await assert.rejects(f.provider.canDisclose(f.actor,'different',f.t,v.fence,'read'),status(403));
  f.state.version='v2';assert.equal(await f.provider.canDisclose(f.actor,f.bearer,f.t,v.fence,'read'),false);
});
test('J rejects changed grant and mismatched input revision',async()=>{
  const f=fixture();f.grant.vehicleId=randomUUID();await assert.rejects(f.preview(),status(403));
  const g=fixture();await assert.rejects(g.provider.read(g.actor,g.bearer,g.t,{...g.read,expectedRevision:3}),status(409));
  assert.equal(g.state.transactions,0);
});
