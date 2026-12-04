import assert from 'node:assert/strict';
import test from 'node:test';
import type {Db,Queryable} from '../src/db/index.ts';
import {PgCustomerPartsAdmission} from '../src/services/customerSuppliedPartsAdmission.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor={userId:id(1),sessionHash:'a'.repeat(64)};
function fixture(){
  let ready=true,live=true,used:number|null=1,calls:unknown[][]=[];
  const q={async one(sql:string,args:unknown[]){
    calls.push(args);
    if(sql.includes('join sessions'))return live?{id:actor.userId}:null;
    assert.match(sql,/on conflict\(account_id,lane\)/);
    assert.match(sql,/excluded.bucket>customer_parts_admission.bucket/);
    return used===null?null:{used};
  }} as unknown as Queryable;
  const db={driver:'pg',async tx(fn:(q:Queryable)=>Promise<unknown>){return fn(q);}} as unknown as Db;
  return {gate:new PgCustomerPartsAdmission(db,()=>ready),calls,setReady:(x:boolean)=>{ready=x;},setLive:(x:boolean)=>{live=x;},
    setUsed:(x:number|null)=>{used=x;}};
}
test('disabled deployment and malformed actor denied before database',async()=>{
  const f=fixture();f.setReady(false);
  assert.equal(await f.gate.admit(actor,id(2),'read'),false);
  f.setReady(true);
  assert.equal(await f.gate.admit({...actor,sessionHash:'bad'},id(2),'read'),false);
  assert.deepEqual(f.calls,[]);
});
test('session revocation stops admission before counter mutation',async()=>{
  const f=fixture();f.setLive(false);
  assert.equal(await f.gate.admit(actor,id(2),'write'),false);
  assert.deepEqual(f.calls,[[actor.userId,actor.sessionHash]]);
});
test('account-wide lanes use same persistent key across orders and sessions',async()=>{
  const f=fixture();
  assert.equal(await f.gate.admit(actor,id(2),'read'),true);
  assert.equal(await f.gate.admit({...actor,sessionHash:'b'.repeat(64)},id(3),'read'),true);
  assert.deepEqual(f.calls[1],[actor.userId,'read',30]);assert.deepEqual(f.calls[3],f.calls[1]);
  await f.gate.admit(actor,id(2),'photo_upload');assert.deepEqual(f.calls[5],[actor.userId,'photo_upload',4]);
});
test('exhausted or invalid counter result fails closed',async()=>{
  const f=fixture();f.setUsed(null);
  assert.equal(await f.gate.admit(actor,id(2),'write'),false);
  f.setUsed(11);assert.equal(await f.gate.admit(actor,id(2),'write'),false);
  f.setUsed(10);assert.equal(await f.gate.admit(actor,id(2),'write'),true);
});
