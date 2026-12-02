import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import type { Queryable } from '../src/db/index.ts';
import { HttpError } from '../src/http/router.ts';
import { createDefectSheet, confirmDefectSheet } from '../src/domain/fleetDefectSheet.ts';
import type { DefectPartReview, DefectPartSelection } from '../src/domain/fleetDefectPartsProjection.ts';
import { FleetDefectPartsEvidence, type DefectPartsEvidencePolicy } from '../src/services/fleetDefectPartsEvidence.ts';

type Scope=Parameters<DefectPartsEvidencePolicy['authorize']>[1];
type Row={id:string;previous_id:string|null;request_hash:string;selection:DefectPartSelection;review:DefectPartReview|null;requestId:string};
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
function fixture(){
  const s:Scope={actorId:randomUUID(),ownerId:randomUUID(),vehicleId:randomUUID(),
    organizationId:randomUUID(),membershipId:randomUUID(),vehicleScopeId:randomUUID(),
    sheetId:randomUUID(),revision:2,canPlan:true};
  const a={actorId:s.actorId,ownerId:s.ownerId,vehicleId:s.vehicleId,canEdit:true,canConfirm:true};
  const at='2026-12-01T10:00:00Z';
  const sheet=confirmDefectSheet(createDefectSheet(s.sheetId,{observedAt:at,
    outcome:'defects_recorded',defects:[{id:'d1',component:'Узел',description:'Дефект'}]},a,at),1,'Осмотр',a,at);
  const item={lineId:'l1',defectId:'d1',catalogPartId:'p1',article:'001',quantity:1};
  const proof:DefectPartReview={...item,ownerId:s.ownerId,vehicleId:s.vehicleId,
    sheetId:s.sheetId,revision:2,compatibility:'compatible',compatibilityEvidenceId:'e1',
    mechanicConfirmation:{actorId:s.actorId,evidenceId:'m1'}};
  const state={allowed:true,valid:true,revision:2,review:proof as DefectPartReview|null,resolveCalls:0,wrongAck:false,writeConflict:false};
  const rows:Row[]=[];
  const scopeValues=[s.organizationId,s.ownerId,s.vehicleId,s.sheetId,s.revision];
  const q={
    async one(sql:string,p:unknown[]){
      if(sql.includes('from fleet_defect_sheets d')){
        assert.deepEqual(p,scopeValues.slice(0,4)); return {revision:state.revision,snapshot:sheet};
      }
      if(sql.startsWith('insert')){
        assert.deepEqual(p.slice(1,6),scopeValues);
        assert.deepEqual(p.slice(14),[s.membershipId,s.vehicleScopeId]);
        assert.match(sql,/i.expires_at>clock_timestamp\(\)/);
        assert.match(sql,/used.intent_id=i.id/);assert.match(sql,/is not distinct from \$11::uuid/);
        assert.match(sql,/on conflict do nothing returning id/);
        if(state.writeConflict)return null;
        const row:Row={id:p[0] as string,requestId:p[8] as string,request_hash:p[9] as string,
          previous_id:p[10] as string|null,selection:structuredClone(p[12]) as DefectPartSelection,
          review:structuredClone(p[13]) as DefectPartReview|null};
        rows.push(row);return {id:state.wrongAck?'wrong':row.id};
      }
      assert.deepEqual(p.slice(0,5),scopeValues);
      if(sql.includes('request_id=$7'))return rows.find(r=>r.requestId===p[6])??null;
      return rows.filter(r=>r.selection.lineId===p[5]).at(-1)??null;
    },
    async query(sql:string,p:unknown[]){
      assert.match(sql,/distinct on\(line_id\)/);
      assert.deepEqual(p.slice(0,5),scopeValues);
      const ids=p[5] as string[];
      return ids.flatMap(line=>{const found=rows.filter(r=>r.selection.lineId===line).at(-1);return found?[found]:[];});
    }
  } as unknown as Queryable;
  const policy:DefectPartsEvidencePolicy={
    async authorize(){return state.allowed},
    async resolve(){state.resolveCalls++;return {approved:true,review:state.review}},
    async revalidate(){return state.valid},
  };
  const store=new FleetDefectPartsEvidence(policy);
  const cmd={requestId:randomUUID(),previousId:null as string|null,intentId:randomUUID(),selection:item};
  return {s,item,proof,state,rows,q,store,cmd,append:()=>store.append(q,s,cmd),
    read:(selection=item)=>store.reviews(q,s,[selection])};
}
test('C exact append and replay returns historical receipt without duplicate evidence',async()=>{
  const f=fixture(), first=await f.append(),again=await f.append();
  assert.equal(first.replayed,false);
  assert.deepEqual(again,{eventId:first.eventId,replayed:true});
  assert.equal(f.rows.length,1);assert.equal(f.state.resolveCalls,1);
  assert.deepEqual((await f.read()).reviews,[f.proof]);
});
test('C reuse of request key with different intent is rejected',async()=>{
  const f=fixture();await f.append();
  await assert.rejects(f.store.append(f.q,f.s,{...f.cmd,intentId:randomUUID()}),status(409));
  assert.equal(f.rows.length,1);
});
test('C stale predecessor cannot overwrite evidence',async()=>{
  const f=fixture();await f.append();
  await assert.rejects(f.store.append(f.q,f.s,{...f.cmd,requestId:randomUUID(),intentId:randomUUID()}),status(409));
  assert.equal(f.rows.length,1);
});
test('C explicit withdrawal advances version and never restores older evidence',async()=>{
  const f=fixture(),first=await f.append(),before=await f.read();
  f.state.review=null;
  await f.store.append(f.q,f.s,{...f.cmd,requestId:randomUUID(),intentId:randomUUID(),previousId:first.eventId});
  const after=await f.read();
  assert.deepEqual(after.reviews,[]);assert.notEqual(before.version,after.version);
  assert.equal(f.rows.length,2);
});
test('C changed selection or revoked evidence is not compatible',async()=>{
  const f=fixture();await f.append();
  const valid=await f.read();
  assert.deepEqual((await f.read({...f.item,quantity:2})).reviews,[]);
  f.state.valid=false;
  const revoked=await f.read();
  assert.deepEqual(revoked.reviews,[]);assert.notEqual(valid.version,revoked.version);
});
test('C unauthorized, obsolete revision and forged review cannot append',async()=>{
  const f=fixture();f.state.allowed=false;
  await assert.rejects(f.append(),status(403));await assert.rejects(f.read(),status(403));
  f.state.allowed=true;f.state.revision=3;
  await assert.rejects(f.append(),status(409));
  f.state.revision=2;f.state.review={...f.proof,quantity:2};
  await assert.rejects(f.append(),/review_selection_mismatch/);
  assert.equal(f.rows.length,0);
});
test('C invalid review authority or unconfirmed database ACK fails closed',async()=>{
  const f=fixture();f.state.valid=false;
  await assert.rejects(f.append(),status(403));assert.equal(f.rows.length,0);
  f.state.valid=true;f.state.wrongAck=true;
  // Caller must roll back the real transaction; fixture does not model rollback.
  await assert.rejects(f.append(),/evidence_insert_unconfirmed/);
});

test('P conditional final insert rejects expiry, consumption or concurrent head without success',async()=>{
  const f=fixture();f.state.writeConflict=true;
  await assert.rejects(f.append(),status(409));assert.equal(f.rows.length,0);
  assert.equal(f.state.resolveCalls,1);
});
test('P conflict preserves original request key for explicit exact retry',async()=>{
  const f=fixture();f.state.writeConflict=true;await assert.rejects(f.append(),status(409));
  f.state.writeConflict=false;const a=await f.append(),b=await f.append();
  assert.equal(a.eventId,b.eventId);assert.equal(b.replayed,true);assert.equal(f.rows.length,1);
});
