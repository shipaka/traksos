import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import type {Queryable} from '../src/db/index.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';
import type {DefectOrganizationAuthorizer,DefectOrganizationGrant} from '../src/services/fleetOrganizationDefectRead.ts';
import {FleetDefectPartsReceiptRead,type DefectPartsReceiptPolicy} from '../src/services/fleetDefectPartsReceiptRead.ts';

const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
function fixture(){
  const actor:AuthUser={id:randomUUID(),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
  const req={actor,organizationId:randomUUID(),vehicleId:randomUUID()};
  const sheetId=randomUUID(),revision=2;
  const grant:DefectOrganizationGrant={actorId:actor.id,organizationId:req.organizationId,vehicleId:req.vehicleId,
    legacyOwnerId:randomUUID(),membershipId:randomUUID(),vehicleScopeId:randomUUID(),canReadDefectSheets:true};
  const rows=Array.from({length:22},(_,i)=>({id:randomUUID(),request_id:randomUUID(),
    created_at:new Date(Date.UTC(2026,11,1,10,0,22-i))}));
  const state={checks:0,queries:0,allow:true,revoke:false,missing:false};
  const scope=[req.organizationId,grant.legacyOwnerId,req.vehicleId,sheetId,revision,actor.id];
  const q={
    async one(sql:string,p:unknown[]){
      assert.doesNotMatch(sql,/snapshot|selection|review/);
      if(sql.includes('fleet_defect_sheet_revisions')){
        assert.deepEqual(p,scope.slice(0,5));
        return state.missing?null:{revision};
      }
      assert.deepEqual(p.slice(0,6),scope);
      return rows.find(r=>r.id===p[6])??null;
    },
    async query(sql:string,p:unknown[]){
      state.queries++;assert.deepEqual(p.slice(0,6),scope);
      assert.match(sql,/e\.actor_id=\$6/);assert.doesNotMatch(sql,/selection|review|request_hash|intent_id/);
      if(sql.includes('e.request_id=$7'))return rows.filter(r=>r.request_id===p[6]);
      const start=p[6]===null?0:rows.findIndex(r=>r.id===p[6])+1;
      return rows.slice(start,start+21);
    },
  } as unknown as Queryable;
  const auth:DefectOrganizationAuthorizer={
    async withAccess(_r,fn){return fn(q,grant);}
  };
  const policy:DefectPartsReceiptPolicy={
    async authorize(tx,s){assert.equal(tx,q);assert.equal(s.revision,revision);state.checks++;
      return state.allow&&!(state.revoke&&state.checks>1);}
  };
  const service=new FleetDefectPartsReceiptRead(auth,policy);
  return {req,grant,sheetId,revision,rows,state,
    read:(f:unknown)=>service.read(req,sheetId,revision,f)};
}
test('H own historical receipt exact key returns minimal DTO',async()=>{
  const f=fixture(),row=f.rows[0],r=await f.read({requestId:row.request_id});
  assert.deepEqual(r,{sheetId:f.sheetId,revision:2,items:[{sheetId:f.sheetId,revision:2,
    eventId:row.id,requestId:row.request_id,recordedAt:row.created_at.toISOString()}],
    nextBeforeEventId:null,observation:'observed'});
  assert.equal(f.state.checks,2);
});
test('H missing request remains not observed, never failed commit',async()=>{
  const f=fixture(),r=await f.read({requestId:randomUUID()});
  assert.equal(r.observation,'not_observed');assert.deepEqual(r.items,[]);
});
test('H bounded actor-scoped pagination uses own event cursor',async()=>{
  const f=fixture(),a=await f.read({beforeEventId:null});
  assert.equal(a.items.length,20);assert.equal(a.nextBeforeEventId,f.rows[19].id);
  const b=await f.read({beforeEventId:a.nextBeforeEventId});
  assert.equal(b.items.length,2);assert.equal(b.nextBeforeEventId,null);
  await assert.rejects(f.read({beforeEventId:randomUUID()}),status(404));
});
test('H historical rights separate from current read grant and checked twice',async()=>{
  const f=fixture();f.state.allow=false;await assert.rejects(f.read({beforeEventId:null}),status(403));
  assert.equal(f.state.queries,0);
  const g=fixture();g.state.revoke=true;await assert.rejects(g.read({beforeEventId:null}),status(403));
});
test('H wrong organization grant and missing historical revision denied',async()=>{
  const f=fixture();f.grant.organizationId=randomUUID();
  await assert.rejects(f.read({beforeEventId:null}),status(403));assert.equal(f.state.queries,0);
  const g=fixture();g.state.missing=true;await assert.rejects(g.read({beforeEventId:null}),status(404));
});
test('H rejects caller supplied actor or mixed filters before lookup',async()=>{
  const f=fixture();
  await assert.rejects(f.read({requestId:randomUUID(),actorId:randomUUID()}));
  await assert.rejects(f.read({requestId:randomUUID(),beforeEventId:null}));
  assert.equal(f.state.queries,0);
});
