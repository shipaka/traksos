import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {createIncidentBatchAdmission,reserveIncidentBatchAdmission,type IncidentAdmissionPolicy} from '../src/services/incidentBatchAdmission.ts';
const actorId='11111111-1111-1111-1111-111111111111',i={actorId,sessionHash:'a'.repeat(64)},other={...i,sessionHash:'b'.repeat(64)};
const p:IncidentAdmissionPolicy={enabled:true,permanentOwnerId:actorId,authorizeLocked:async()=>true,
  lanes:{run:{windowSeconds:60,global:60,owner:50,session:25},receipt:{windowSeconds:60,global:5,owner:4,session:3},
    capability:{windowSeconds:60,global:5,owner:4,session:3}}};
type Row={scope:string;scope_key:string;used:number;window_seconds:number;window_start:string};
function fixture(){
  let start='120',primary=true,locked=true,writes=0,failAt=0,txs=0;
  let rows=new Map<string,Row>();
  const q={query:async()=>[],one:async(sql:string,v:unknown[]=[])=>{
    if(sql.includes('pg_is_in_recovery'))return {primary};
    if(sql.includes('pg_try_advisory'))return {acquired:locked};
    if(sql.includes('join sessions'))return {id:actorId};
    if(sql.includes('floor(extract'))return {window_start:start};
    const key=v.slice(0,3).join(':');
    if(sql.includes('for update'))return rows.get(key)??null;
    if(sql.includes('insert into public.incident_batch_admission')||sql.includes('update public.incident_batch_admission')){
      writes++;
      const update=sql.includes('update public.incident_batch_admission');
      const row={scope:String(v[1]),scope_key:String(v[2]),used:Number(v[3]),
        window_seconds:Number(update?v[7]:v[4]),window_start:String(update?v[4]:v[5])};
      rows.set(key,row);return failAt===writes?{...row,used:-1}:row;
    }
    throw Error('unexpected SQL');
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{txs++;const old=new Map(rows);try{return await fn(q);}catch(e){rows=old;throw e;}}} as unknown as Db;
  return {db,rows:()=>[...rows.values()],writes:()=>writes,txs:()=>txs,clock:(s:string)=>{start=s;},
    replica:()=>{primary=false;},busy:()=>{locked=false;},fail:(n:number)=>{failAt=n;}};
}
test('disabled, malformed policy and untrusted identity cannot charge',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  assert.equal(createIncidentBatchAdmission(f.db,undefined),null);
  for(const policy of [undefined,{...p,enabled:false},{...p,lanes:{...p.lanes,run:{...p.lanes.run,windowSeconds:0}}}])
    assert.equal(await reserveIncidentBatchAdmission(f.db,policy,i,'run',5),false);
  assert.equal(await reserveIncidentBatchAdmission(f.db,p,{...i,actorId:'bad'},'run',5),false);
  assert.equal(await reserveIncidentBatchAdmission(f.db,p,i,'run',26),false);
  assert.equal(f.txs(),0);
});
test('weighted run charges all scopes and session switching cannot reset owner budget',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),a=createIncidentBatchAdmission(f.db,p)!;
  assert.equal(await a.reserveBatch(i,25),true);assert.equal(await a.reserveBatch(i,1),false);
  assert.equal(await a.reserveBatch(other,25),true);
  assert.equal(await a.reserveBatch({...i,sessionHash:'c'.repeat(64)},1),false);
  assert.deepEqual(f.rows().map(r=>r.used).sort((a,b)=>a-b),[25,25,50,50]);
  assert.equal(f.writes(),6);
});
test('receipt and capability use independent fixed-cost budgets',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),a=createIncidentBatchAdmission(f.db,p)!;
  for(let n=0;n<3;n++)assert.equal(await a.reserveReceipt(i),true);
  assert.equal(await a.reserveReceipt(i),false);
  assert.equal(await a.reserveCapability(i),true);
  assert.equal(await a.reserveBatch(i,25),true);
  assert.equal(await reserveIncidentBatchAdmission(f.db,p,i,'receipt',2),false);
});
test('new forward window resets only the charged scope; backwards clock fails closed',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),a=createIncidentBatchAdmission(f.db,p)!;
  assert.equal(await a.reserveBatch(i,25),true);f.clock('180');
  assert.equal(await a.reserveBatch(i,5),true);
  assert.deepEqual(f.rows().map(r=>r.used),[5,5,5]);
  f.clock('120');assert.equal(await a.reserveBatch(i,1),false);
  assert.deepEqual(f.rows().map(r=>r.used),[5,5,5]);
});
test('replica, contested lane and live authority denial produce no charge',async()=>{
  if(config.sandboxInstance)return;
  for(const type of ['replica','busy','denied']){
    const f=fixture();if(type==='replica')f.replica();if(type==='busy')f.busy();
    const policy=type==='denied'?{...p,authorizeLocked:async()=>false}:p;
    assert.equal(await reserveIncidentBatchAdmission(f.db,policy,i,'run',5),false);assert.equal(f.writes(),0);
  }
});
test('failed write acknowledgement rolls all three charges back',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();f.fail(2);
  assert.equal(await reserveIncidentBatchAdmission(f.db,p,i,'run',5),false);assert.equal(f.rows().length,0);
});
test('window policy mismatch never replaces persistent state',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();await reserveIncidentBatchAdmission(f.db,p,i,'run',5);
  const changed={...p,lanes:{...p.lanes,run:{...p.lanes.run,windowSeconds:120}}};
  assert.equal(await reserveIncidentBatchAdmission(f.db,changed,i,'run',5),false);assert.equal(f.writes(),3);
});
test('factory snapshots explicit lane values before callers can mutate configuration',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),policy={...p,lanes:{...p.lanes,run:{...p.lanes.run}}};
  const a=createIncidentBatchAdmission(f.db,policy)!;policy.lanes.run.session=1000;
  assert.equal(await a.reserveBatch(i,25),true);assert.equal(await a.reserveBatch(i,1),false);
});
