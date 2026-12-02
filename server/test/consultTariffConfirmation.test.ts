import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scryptSync,createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {config} from '../src/config.ts';
import {ConsultTariffConfirmation,verifyConsultAdminPassword} from '../src/services/consultTariffConfirmation.ts';
const actorId='00000000-0000-4000-8000-000000000001',phone='+79990000001',sessionHash='a'.repeat(64),binding={actorId,sessionHash};
const review={settingsAuditId:'101',pricingDigest:'b'.repeat(64),lastDecisionId:null};
const password='synthetic-test-password',salt='c'.repeat(32);
const stored='scrypt:'+salt+':'+scryptSync(password,Buffer.from(salt,'hex'),64).toString('hex');
const options={enabled:true,approvers:[actorId],ttlSeconds:60};
function fixture(){
  let currentHash=stored,live=true,attempts=0,expired=false,txs=0;
  let row:unknown[]|null=null;
  const q={
    async one(sql:string,p:unknown[]=[]){
      if(sql.includes('from users'))return p[0]===actorId?{id:actorId,phone,password_hash:currentHash}:null;
      if(sql.includes('from sessions'))return live&&p[0]===sessionHash&&p[1]===actorId?{ok:1}:null;
      if(sql.startsWith('insert into auth_login_attempts')){assert.deepEqual(p,[phone]);return attempts<10?{attempts:++attempts}:null;}
      if(sql.startsWith('insert into consult_tariff_confirmations')){row=[...p];expired=false;return {grant_hash:p[2]};}
      if(sql.startsWith('delete from consult_tariff_confirmations')){
        if(expired||!row||p.some((v,i)=>v!==row![i]))return null;
        row=null;return {grant_hash:p[2]};
      }
      throw new Error('unexpected SQL '+sql);
    }
  } as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){txs++;const before=row;try{return await fn(q);}catch(e){row=before;throw e;}}} as Db;
  const s=new ConsultTariffConfirmation(db,options);
  const consume=(b:typeof binding,r:typeof review,d:'approve'|'revoke',token:string)=>db.tx(q=>s.consumeInTransaction(q,b,r,d,token));
  return {db,q,s,consume,get row(){return row;},get attempts(){return attempts;},get txs(){return txs;},
    expire:()=>{expired=true;},revoke:()=>{live=false;},changePassword:()=>{currentHash=stored.replace(/.$/,'0');if(currentHash===stored)currentHash=stored.replace(/.$/,'1');}};
}
// Use only synthetic configured identities, never production credentials.
async function withAdmin(fn:()=>Promise<void>){
  const before=config.adminPhones,insurer=config.insurerPrimaryPhone;
  config.adminPhones=[phone];config.insurerPrimaryPhone='';
  try{await fn();}finally{config.adminPhones=before;config.insurerPrimaryPhone=insurer;}
}
test('canonical scrypt format checks actual password and rejects invitation/malformed hashes',async()=>{
  assert.equal(await verifyConsultAdminPassword(password,stored),true);
  assert.equal(await verifyConsultAdminPassword('wrong',stored),false);
  assert.equal(await verifyConsultAdminPassword(password,'insurer-invite:'+stored),false);
  assert.equal(await verifyConsultAdminPassword(password,'scrypt:bad:bad'),false);
});
test('default-off, invalid scope or TTL fail before database access',async()=>{
  const f=fixture();
  assert.equal(await new ConsultTariffConfirmation(f.db,{...options,enabled:false}).issue(binding,review,'approve',password),null);
  assert.equal(await new ConsultTariffConfirmation(f.db,{...options,ttlSeconds:121}).issue(binding,review,'approve',password),null);
  assert.equal(await f.s.issue({...binding,sessionHash:'bad'},review,'approve',password),null);assert.equal(f.txs,0);
});
test('wrong password charges persistent shared attempt; valid password yields only hashed grant at rest',()=>withAdmin(async()=>{
  const f=fixture();assert.equal(await f.s.issue(binding,review,'approve','wrong'),null);assert.equal(f.attempts,1);
  const token=await f.s.issue(binding,review,'approve',password);assert.match(token!,/^[A-Za-z0-9_-]{43}$/);assert.equal(f.attempts,2);
  assert.equal(f.row![2],createHash('sha256').update('traksos:consult-tariff-confirmation:v1\n'+token).digest('hex'));
  assert.ok(!JSON.stringify(f.row).includes(token!));assert.ok(!JSON.stringify(f.row).includes(password));assert.ok(!JSON.stringify(f.row).includes(stored));
}));
test('exact scope and decision, one-use consume and expiry',()=>withAdmin(async()=>{
  const f=fixture(),token=(await f.s.issue(binding,review,'approve',password))!;
  assert.equal(await f.consume(binding,review,'revoke',token),false);
  assert.equal(await f.consume(binding,{...review,settingsAuditId:'102'},'approve',token),false);
  assert.equal(await f.consume(binding,review,'approve',token),true);
  assert.equal(await f.consume(binding,review,'approve',token),false);
  const g=fixture(),next=(await g.s.issue(binding,review,'approve',password))!;g.expire();
  assert.equal(await g.consume(binding,review,'approve',next),false);
}));
test('fresh confirmation invalidates earlier grant; password change and revoked session invalidate outstanding grant',()=>withAdmin(async()=>{
  const f=fixture(),a=(await f.s.issue(binding,review,'approve',password))!,b=(await f.s.issue(binding,review,'approve',password))!;
  assert.notEqual(a,b);assert.equal(await f.consume(binding,review,'approve',a),false);f.changePassword();assert.equal(await f.consume(binding,review,'approve',b),false);
  const g=fixture(),c=(await g.s.issue(binding,review,'approve',password))!;g.revoke();assert.equal(await g.consume(binding,review,'approve',c),false);
}));
test('transaction-bound consumption may be rolled back with decision audit, never creates a decision itself',()=>withAdmin(async()=>{
  const f=fixture(),token=(await f.s.issue(binding,review,'approve',password))!;
  await assert.rejects(f.db.tx(async q=>{assert.equal(await f.s.consumeInTransaction(q,binding,review,'approve',token),true);throw new Error('synthetic rollback');}),/synthetic rollback/);
  assert.ok(f.row);assert.equal(await f.consume(binding,review,'approve',token),true);
}));
