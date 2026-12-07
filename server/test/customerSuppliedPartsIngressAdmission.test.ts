import assert from 'node:assert/strict';
import test from 'node:test';
import type {Db,Queryable} from '../src/db/index.ts';
import {customerPartsNetworkSlot,PgCustomerPartsIngressAdmission} from '../src/services/customerSuppliedPartsIngressAdmission.ts';
const key=Buffer.alloc(32,7);
function fixture(){
  let ready=true,network=true,global=true,clock='200',commits=0,rollbacks=0;
  const calls:unknown[][]=[];
  const q={async one(sql:string,args:unknown[]=[]){
    if(sql.includes('clock_timestamp'))return {bucket:clock};
    assert.match(sql,/on conflict\(lane,slot\)/);calls.push(args);
    return (args[1]===256?global:network)?{used:1}:null;
  }} as unknown as Queryable;
  const db={driver:'pg',async tx(fn:(q:Queryable)=>Promise<unknown>){
    try{const r=await fn(q);commits++;return r;}catch(e){rollbacks++;throw e;}
  }} as unknown as Db;
  const limiter=new PgCustomerPartsIngressAdmission(db,()=>ready,key);
  return {limiter,calls,stats:()=>[commits,rollbacks],ready:(x:boolean)=>{ready=x;},network:(x:boolean)=>{network=x;},
    global:(x:boolean)=>{global=x;},clock:(x:string)=>{clock=x;}};
}
test('network slot is bounded, deterministic and canonical for IPv6 variants',()=>{
  const slot=customerPartsNetworkSlot('192.0.2.1',key);
  assert.ok(Number.isInteger(slot)&&slot>=0&&slot<256);
  assert.equal(slot,customerPartsNetworkSlot('192.0.2.1',key));
  assert.equal(customerPartsNetworkSlot('2001:0db8:0:0:0:0:0:1',key),customerPartsNetworkSlot('2001:db8::1',key));
  for(const ip of ['','192.0.2.1, 198.51.100.1','unknown','fe80::1%eth0'])assert.throws(()=>customerPartsNetworkSlot(ip,key));
});
test('invalid network identity and disabled readiness do not touch quotas',async()=>{
  const f=fixture();const bad=f.limiter.forTrustedNetwork('untrusted');
  assert.equal(bad.enabled(),false);assert.equal(await bad.admitBeforeBody('read'),false);
  f.ready(false);assert.equal(await f.limiter.forTrustedNetwork('192.0.2.1').admitBeforeBody('read'),false);
  assert.deepEqual(f.stats(),[0,0]);assert.deepEqual(f.calls,[]);
});
test('network and global charges share the same database clock window',async()=>{
  const f=fixture();const gate=f.limiter.forTrustedNetwork('192.0.2.1');
  assert.equal(await gate.admitBeforeBody('photo_upload'),true);
  assert.deepEqual(f.calls,[['photo_upload',customerPartsNetworkSlot('192.0.2.1',key),'200',4],['photo_upload',256,'200',60]]);
  assert.deepEqual(f.stats(),[1,0]);
});
test('network denial does not consume global capacity',async()=>{
  const f=fixture();f.network(false);
  assert.equal(await f.limiter.forTrustedNetwork('192.0.2.1').admitBeforeBody('write'),false);
  assert.equal(f.calls.length,1);assert.deepEqual(f.stats(),[0,1]);
});
test('global denial rolls back transaction including network charge',async()=>{
  const f=fixture();f.global(false);
  assert.equal(await f.limiter.forTrustedNetwork('192.0.2.1').admitBeforeBody('read'),false);
  assert.equal(f.calls.length,2);assert.deepEqual(f.stats(),[0,1]);
});
test('malformed database clock rejects without counter update',async()=>{
  const f=fixture();f.clock('-1');
  assert.equal(await f.limiter.forTrustedNetwork('192.0.2.1').admitBeforeBody('read'),false);
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.stats(),[0,1]);
});
