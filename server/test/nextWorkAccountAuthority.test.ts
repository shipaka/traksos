import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {NextWorkAccountAuthority,NextWorkVehicleAuthority} from '../src/services/nextWorkAccountAuthority.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor={performerId:id(1),sessionHash:'ab'.repeat(32)},scope={...actor,completedOrderId:id(2)};
const active={deletion_pending:false},pending={deletion_pending:true};
const vehicle={vehicle_id:id(5),client_id:id(6),created_by:id(6),brand:'MAN',model:'TGX',year:2020,driver_id:null,creator_owner_id:null,relation:'owner'};
function harness(rows:unknown[],permit=true){
  const calls:{sql:string;params?:unknown[]}[]=[],checked:string[]=[];
  const q:Queryable={async query<T>():Promise<T[]>{throw Error('unexpected');},
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{calls.push({sql,params});return (rows.shift()??null) as T|null;}};
  const account=new NextWorkAccountAuthority({async permitsRead(){checked.push('read');return permit;},
    async permitsChange(){checked.push('change');return permit;}});
  const v=new NextWorkVehicleAuthority({async permits(){checked.push('vehicle');return permit;}});
  return {q,account,v,calls,checked};
}
test('explicit self-service authority is required for read and change',async()=>{
  const h=harness([active,active]);assert.equal(await h.account.permitsRead(h.q,actor),true);
  assert.deepEqual(h.checked,['read']);assert.match(h.calls[0]!.sql,/u.deleted_at is null/);
  const denied=harness([active],false);assert.equal(await denied.account.permitsRead(denied.q,actor),false);
});
test('pending deletion denies enable but preserves authenticated read and withdrawal',async()=>{
  const i={enabled:true,expectedRevision:1,termsVersion:'v1'};
  const h=harness([pending]);assert.equal(await h.account.permitsChange(h.q,actor,i),false);
  assert.equal(h.checked.length,0);
  const r=harness([pending,pending]);assert.equal(await r.account.permitsRead(r.q,actor),true);
  const w=harness([pending,pending]);assert.equal(await w.account.permitsChange(w.q,actor,{...i,enabled:false}),true);
});
test('new deletion or session disappearance during enable denies',async()=>{
  for(const rows of [[active,pending],[active,null]]){
    const h=harness(rows);assert.equal(await h.account.permitsChange(h.q,actor,{enabled:true,expectedRevision:0,termsVersion:'v1'}),false);
  }
});
test('direct owner vehicle evidence and independent policy are both required',async()=>{
  const h=harness([active,vehicle,active,vehicle]);assert.equal(await h.v.permits(h.q,scope,id(3),id(4)),true);
  assert.deepEqual(h.checked,['vehicle']);assert.match(h.calls[1]!.sql,/v.owner_id=o.client_id/);
  assert.match(h.calls[1]!.sql,/a.owner_id=c.id/);
  assert.match(h.calls[1]!.sql,/v.driver_id=a.id/);
  for(const rows of [[pending],[active,null],[active,{...vehicle,created_by:id(7)}]]){
    const bad=harness(rows);assert.equal(await bad.v.permits(bad.q,scope,id(3),id(4)),false);
  }
});
test('changed vehicle evidence, deletion or residual denial rejects hint',async()=>{
  for(const rows of [[active,vehicle,pending],[active,vehicle,active,{...vehicle,brand:'DAF'}]]){
    const h=harness(rows);assert.equal(await h.v.permits(h.q,scope,id(3),id(4)),false);
  }
  const h=harness([active,vehicle],false);assert.equal(await h.v.permits(h.q,scope,id(3),id(4)),false);
});

test('current fleet driver must be assigned to this exact vehicle and owner',async()=>{
  const driver={...vehicle,created_by:id(7),driver_id:id(7),creator_owner_id:id(6),relation:'driver'};
  const h=harness([active,driver,active,driver]);assert.equal(await h.v.permits(h.q,scope,id(3),id(4)),true);
  for(const changed of [{...driver,driver_id:id(8)},{...driver,creator_owner_id:id(8)},{...driver,driver_id:null},{...driver,created_by:id(1)}]){
    const bad=harness([active,changed]);assert.equal(await bad.v.permits(bad.q,scope,id(3),id(4)),false);assert.equal(bad.checked.length,0);
  }
  const reassigned=harness([active,driver,active,{...driver,driver_id:id(8)}]);
  assert.equal(await reassigned.v.permits(reassigned.q,scope,id(3),id(4)),false);
});
