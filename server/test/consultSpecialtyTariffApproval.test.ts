import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {ConsultSpecialtyTariffApproval,type TariffApprovalReview} from '../src/services/consultSpecialtyTariffApproval.ts';
import {approvedConsultTariffFromSettings,consultPricingDigest} from '../src/services/consultSpecialtyApprovedTariff.ts';
const actorId='00000000-0000-4000-8000-000000000001',sessionHash='a'.repeat(64),auth={actorId,sessionHash};
const grant=Buffer.alloc(32,8).toString('base64url');
const config={enabled:true,specialties:['electric'],approvers:[actorId]};
const pricing={consult:{price:70000,backDiscount:20000,backHours:48,autoCloseHours:24,specialtyEnabled:true,specialtyPrices:{electric:95000}}};
const review:TariffApprovalReview={settingsAuditId:'101',pricingDigest:consultPricingDigest(pricing)!,lastDecisionId:null};
function fixture(){
  let stored:unknown=pricing,update='101',allowed=true,sessionReads=0,expireAt=Infinity,failInsert=false,txs=0,available=true,redemptions=0;
  let head:{id:string;action:string;actor_id:string;data:unknown}|null=null;
  const calls:string[]=[];
  const q={
    async query(sql:string,p:unknown[]){calls.push(sql);assert.deepEqual(p,['traksos-settings:pricing']);return [];},
    async one(sql:string,p:unknown[]=[]){calls.push(sql);
      if(sql.includes('from settings'))return {value:stored};
      if(sql.includes("action='settings.update'"))return {id:update};
      if(sql.includes('from audit_log'))return head;
      if(sql.includes('from users'))return allowed&&p[0]===actorId?{id:actorId}:null;
      if(sql.includes('from sessions'))return p[0]===sessionHash&&p[1]===actorId&&++sessionReads<expireAt?{ok:1}:null;
      if(sql.startsWith('insert into audit_log')){
        if(failInsert)return null;
        assert.equal(p[0],actorId);assert.equal(p[2],'pricing');
        head={id:String(Math.max(Number(update),Number(head?.id??0))+1),action:p[1] as string,actor_id:actorId,data:p[3]};
        return {id:head.id};
      }
      throw new Error('unexpected SQL '+sql);
    }
  } as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){txs++;const prev=head,priorGrant=available;try{return await fn(q);}catch(e){head=prev;available=priorGrant;throw e;}}} as Db;
  const consumer={async consumeInTransaction(tx:Queryable,a:typeof auth,r:TariffApprovalReview,d:'approve'|'revoke',token:string){
    assert.equal(tx,q);assert.deepEqual(a,auth);assert.equal(r.settingsAuditId,update);assert.equal(token,grant);
    assert.ok(d==='approve'||d==='revoke');assert.equal(calls[0].includes('advisory'),true);
    redemptions++;if(!available)return false;available=false;return true;
  }};
  const service=new ConsultSpecialtyTariffApproval(db,config,true,consumer);
  return {db,q,service,calls,get head(){return head;},get txs(){return txs;},get available(){return available;},get redemptions(){return redemptions;},renew:()=>{available=true;},deny:()=>{allowed=false;},expire:(n:number)=>{expireAt=n;},fail:()=>{failInsert=true;},update:(id:string)=>{update=id;},stored:(v:unknown)=>{stored=v;},review:()=>({settingsAuditId:update,pricingDigest:consultPricingDigest(stored)!,lastDecisionId:head?.id??null})};
}
test('default off, wrong actor, malformed review and unconfirmed decision make no transaction',async()=>{
  const f=fixture();
  assert.deepEqual(await new ConsultSpecialtyTariffApproval(f.db,config).decide(auth,review,'approve',grant),{kind:'unavailable'});
  assert.deepEqual(await f.service.decide({...auth,actorId:'00000000-0000-4000-8000-000000000009'},review,'approve',grant),{kind:'unavailable'});
  assert.deepEqual(await f.service.decide(auth,{...review,pricingDigest:'bad'},'approve',grant),{kind:'unavailable'});
  assert.deepEqual(await f.service.decide(auth,review,'approve',false as unknown as string),{kind:'unavailable'});assert.equal(f.txs,0);
});
test('canonical settings approval is readable by P, revoke blocks it without changing settings',async()=>{
  const f=fixture(),resolve=approvedConsultTariffFromSettings(config);
  assert.deepEqual(await f.service.decide(auth,review,'approve',grant),{kind:'recorded',decision:'approve',revision:'consult-audit:102'});
  assert.deepEqual(await resolve(f.q,pricing,'electric'),{enabled:true,revision:'consult-audit:102',specialties:{electric:95000}});
  f.renew();assert.deepEqual(await f.service.decide(auth,f.review(),'revoke',grant),{kind:'recorded',decision:'revoke',revision:'consult-audit:103'});
  assert.equal(await resolve(f.q,pricing,'electric'),null);
  assert.ok(f.calls.every(s=>!/^update |^delete /i.test(s)));
});
test('stale head, duplicate approval and repeated revoke never write fresh events',async()=>{
  const f=fixture();await f.service.decide(auth,review,'approve',grant);
  assert.deepEqual(await f.service.decide(auth,review,'revoke',grant),{kind:'unavailable'});
  assert.deepEqual(await f.service.decide(auth,f.review(),'approve',grant),{kind:'unavailable'});
  f.renew();await f.service.decide(auth,f.review(),'revoke',grant);
  assert.deepEqual(await f.service.decide(auth,f.review(),'revoke',grant),{kind:'unavailable'});
  assert.equal(f.calls.filter(x=>x.startsWith('insert')).length,2);
});
test('pricing update even with identical snapshot or changed digest invalidates reviewed approval',async()=>{
  const f=fixture();f.update('103');assert.deepEqual(await f.service.decide(auth,review,'approve',grant),{kind:'unavailable'});
  const g=fixture();g.stored({...pricing,roundTo:100});assert.deepEqual(await g.service.decide(auth,review,'approve',grant),{kind:'unavailable'});
});
test('invalid specialty list prevents approval but disabled changed pricing still permits explicit revoke',async()=>{
  const f=fixture();f.stored({consult:{price:70000}});assert.deepEqual(await f.service.decide(auth,f.review(),'approve',grant),{kind:'unavailable'});
  const g=fixture();await g.service.decide(auth,review,'approve',grant);
  g.stored({consult:{price:70000}});g.update('103');g.renew();
  assert.equal((await g.service.decide(auth,g.review(),'revoke',grant)).kind,'recorded');
});
test('revoked admin and expired session before insert cannot approve',async()=>{
  const f=fixture();f.deny();assert.deepEqual(await f.service.decide(auth,review,'approve',grant),{kind:'unavailable'});
  const g=fixture();g.expire(1);assert.deepEqual(await g.service.decide(auth,review,'approve',grant),{kind:'unavailable'});
  assert.equal(f.head,null);assert.equal(g.head,null);
});
test('failed audit insert or final session check throws and rolls back',async()=>{
  const f=fixture();f.fail();await assert.rejects(f.service.decide(auth,review,'approve',grant),/audit_insert_invalid/);assert.equal(f.head,null);
  const g=fixture();g.expire(2);await assert.rejects(g.service.decide(auth,review,'approve',grant),/session_changed/);assert.equal(g.head,null);
});

test('read-only review binds exact current price, update and decision head',async()=>{
  const f=fixture();
  const first=await f.service.read(auth);
  assert.deepEqual(first,{kind:'review',review,status:'unapproved',prices:[{specialty:'electric',total:95000}],canApprove:true,canRevoke:false});
  assert.ok(f.calls.every(sql=>sql.startsWith('select')));
  await f.service.decide(auth,review,'approve',grant);
  const approved=await f.service.read(auth);
  assert.equal(approved?.status,'recorded');assert.equal(approved?.review.lastDecisionId,'102');assert.equal(approved?.canApprove,false);
  f.update('103');
  const stale=await f.service.read(auth);assert.equal(stale?.status,'stale');assert.equal(stale?.canApprove,true);assert.equal(stale?.canRevoke,true);
});
test('review does not expose prices or decision head after authority loss',async()=>{
  const f=fixture();f.deny();assert.equal(await f.service.read(auth),null);
  const g=fixture();g.expire(1);assert.equal(await g.service.read(auth),null);
  const h=fixture();assert.equal(await new ConsultSpecialtyTariffApproval(h.db,config).read(auth),null);assert.equal(h.txs,0);
});
test('disabled prices may be explicitly revoked but not approved',async()=>{
  const f=fixture();await f.service.decide(auth,review,'approve',grant);f.stored({consult:{price:70000}});f.update('103');
  const r=await f.service.read(auth);assert.deepEqual(r?.prices,[]);assert.equal(r?.canApprove,false);assert.equal(r?.canRevoke,true);
});

test('missing confirmation provider and legacy boolean cannot authorize a write',async()=>{
  const f=fixture(),noConsumer=new ConsultSpecialtyTariffApproval(f.db,config,true);
  assert.deepEqual(await noConsumer.decide(auth,review,'approve',grant),{kind:'unavailable'});
  assert.deepEqual(await f.service.decide(auth,review,'approve',true as unknown as string),{kind:'unavailable'});
  assert.equal(f.txs,0);assert.equal(f.redemptions,0);
});
test('grant redemption shares audit transaction, rolls back on audit failure',async()=>{
  const f=fixture();f.fail();
  await assert.rejects(f.service.decide(auth,review,'approve',grant),/audit_insert_invalid/);
  assert.equal(f.available,true);assert.equal(f.head,null);assert.equal(f.redemptions,1);
});
test('stale review does not redeem a grant and successful decision requires a fresh grant',async()=>{
  const f=fixture();f.update('103');
  assert.deepEqual(await f.service.decide(auth,review,'approve',grant),{kind:'unavailable'});assert.equal(f.redemptions,0);
  assert.equal((await f.service.decide(auth,f.review(),'approve',grant)).kind,'recorded');assert.equal(f.available,false);
  assert.deepEqual(await f.service.decide(auth,f.review(),'revoke',grant),{kind:'unavailable'});
  assert.equal(f.head?.action,'consult.tariff.approved');
});
