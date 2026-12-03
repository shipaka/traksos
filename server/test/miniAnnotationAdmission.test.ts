import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {miniAdmissionNetwork,PgMiniAnnotationAdmission} from '../src/services/miniAnnotationAdmission.ts';

function setup(){
  let rows=new Map<string,{bucket:string;used:number}>();
  let transactions=0;let bucket='100';let ready=true;let denyGlobal=false;
  const calls:unknown[][]=[];
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    transactions++;const copy=new Map(rows);
    const q={async one(sql:string,params:unknown[]=[]){
      if(sql.includes('clock_timestamp()'))return {bucket};
      assert.match(sql,/on conflict\(action,dimension,slot\)/);
      calls.push(params);
      const [action,dim,slot,b,max]=params as [string,string,number,string,number];
      const key=[action,dim,slot].join(':');
      const old=copy.get(key);
      if(denyGlobal&&dim==='global')return null;
      if(old&&(Number(b)<Number(old.bucket)||(b===old.bucket&&old.used>=max)))return null;
      const used=old&&old.bucket===b?old.used+1:1;
      copy.set(key,{bucket:b,used});return {used};
    }} as unknown as Queryable;
    const value=await fn(q);rows=copy;return value;
  }} as unknown as Db;
  const admission=new PgMiniAnnotationAdmission(db,()=>ready,Buffer.alloc(32,7));
  return {admission,calls,rows:()=>rows,transactions:()=>transactions,
    setBucket:(v:string)=>{bucket=v;},setReady:(v:boolean)=>{ready=v;},
    denyGlobal:()=>{denyGlobal=true;}};
}
test('canonical network identity groups IPv6 /64 and mapped IPv4',()=>{
  assert.equal(miniAdmissionNetwork('::ffff:192.0.2.1'),miniAdmissionNetwork('192.0.2.1'));
  assert.equal(miniAdmissionNetwork('2001:0db8:0:1::1'),miniAdmissionNetwork('2001:db8:0:1:abcd::2'));
  assert.notEqual(miniAdmissionNetwork('2001:db8:0:1::1'),miniAdmissionNetwork('2001:db8:0:2::1'));
  for(const ip of ['','not-ip','127.0.0.1, 1.2.3.4','fe80::1%eth0'])
    assert.equal(miniAdmissionNetwork(ip),null);
});
test('network cap resets by DB minute, not client time',async()=>{
  const h=setup();
  for(let i=0;i<10;i++)assert.equal(await h.admission.admitBeforeBody('upload','192.0.2.1'),true);
  assert.equal(await h.admission.admitBeforeBody('upload','192.0.2.1'),false);
  h.setBucket('101');assert.equal(await h.admission.admitBeforeBody('upload','192.0.2.1'),true);
  h.setBucket('99');assert.equal(await h.admission.admitBeforeBody('upload','192.0.2.1'),false);
});
test('global denial rolls back network charge',async()=>{
  const h=setup();h.denyGlobal();
  assert.equal(await h.admission.admitBeforeBody('append','192.0.2.1'),false);
  assert.equal(h.rows().size,0);assert.equal(h.calls.length,2);
});
test('credential slot independent of network and no raw identity stored',async()=>{
  const h=setup();const credentialHash='a'.repeat(64);
  for(let i=1;i<=5;i++)assert.equal(await h.admission.rateAllowed({
    ip:'192.0.2.'+i,credentialHash,action:'upload'}),true);
  assert.equal(await h.admission.rateAllowed({ip:'192.0.2.6',credentialHash,action:'upload'}),false);
  assert.equal(h.rows().size,1);
  assert.ok(h.calls.every(p=>p[1]==='credential'&&Number(p[2])>=0&&Number(p[2])<1024));
  assert.ok(!JSON.stringify(h.calls).includes(credentialHash));
  assert.ok(!JSON.stringify(h.calls).includes('192.0.2.'));
});
test('disabled or invalid requests fail without opening quota transaction',async()=>{
  const h=setup();h.setReady(false);
  assert.equal(await h.admission.admitBeforeBody('read','192.0.2.1'),false);
  h.setReady(true);
  assert.equal(await h.admission.admitBeforeBody('read','bad-ip'),false);
  assert.equal(await h.admission.rateAllowed({ip:'192.0.2.1',action:'read',credentialHash:'invalid'}),false);
  assert.equal(h.transactions(),0);
});
