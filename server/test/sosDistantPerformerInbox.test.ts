import {test} from 'node:test';
import assert from 'node:assert/strict';
import {distantGrantStatus,type DistantGrantFacts} from '../src/domain/sosDistantGrantStatus.ts';
import {SosDistantPerformerInbox} from '../src/services/sosDistantPerformerInbox.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {sha256} from '../src/util.ts';

const f:DistantGrantFacts={withdrawn:false,revoked:false,superseded:false,currentSearch:true,
  expired:false,published:false,customerDecision:null,anotherAccepted:false};
test('status reflects current usability separately from historic decision',()=>{
  assert.equal(distantGrantStatus(f),'pending');
  assert.equal(distantGrantStatus({...f,published:true}),'published');
  assert.equal(distantGrantStatus({...f,published:true,customerDecision:'accept',expired:true}),'accepted_intent');
  assert.equal(distantGrantStatus({...f,published:true,customerDecision:'decline'}),'declined_intent');
  assert.equal(distantGrantStatus({...f,published:true,customerDecision:'accept',withdrawn:true}),'withdrawn');
  assert.equal(distantGrantStatus({...f,revoked:true}),'revoked');
  assert.equal(distantGrantStatus({...f,superseded:true}),'superseded');
  assert.equal(distantGrantStatus({...f,anotherAccepted:true}),'closed');
  assert.equal(distantGrantStatus({...f,currentSearch:false}),'closed');
  assert.equal(distantGrantStatus({...f,expired:true}),'expired');
});
const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const actor={id:id(2),bearer:'a'.repeat(43)};
function row(n:number){
  const terms={offerId:id(n),orderId:id(1),customerId:id(3),performerId:actor.id,
    searchGeneration:'8',revision:1,service:'electric',pricingSnapshotId:id(4),
    callOutTotalKopecks:210000,currency:'RUB',offeredAt:'2026-12-03T08:00:00.000Z',
    expiresAt:'2026-12-03T09:00:00.000Z',arrivalFrom:'2026-12-04T08:00:00.000Z',
    arrivalTo:'2026-12-04T10:00:00.000Z',roadEtaMinutes:null};
  return {terms,compensation:{grossCallOutKopecks:200000,clientFeeKopecks:10000,customerTotalKopecks:210000,
      performerCommissionKopecks:10000,performerNetCallOutKopecks:190000},order_id:terms.orderId,offer_id:terms.offerId,performer_id:actor.id,revision:'1',
    service:terms.service,client_id:terms.customerId,withdrawn:false,revoked:false,superseded:false,
    published:false,current_search:true,another_accepted:false,decision:null};
}
function fixture(){
  let live=true,enabled=true,rows=Array.from({length:31},(_,i)=>row(100-i));
  const calls:{sql:string;params:unknown[]}[]=[];
  const q={one:async(sql:string,params:unknown[]=[])=>{
    calls.push({sql,params});
    if(sql.includes('from sessions'))return live?{roles:['master']}:null;
    if(sql.includes('clock_timestamp() as now'))return {now:new Date('2026-12-03T08:10:00Z')};
    throw Error('Unexpected SQL');
  },query:async(sql:string,params:unknown[])=>{calls.push({sql,params});return rows;}} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  return {service:new SosDistantPerformerInbox(db,async()=>enabled),calls,
    setLive:(v:boolean)=>{live=v;},setEnabled:(v:boolean)=>{enabled=v;},setRows:(v:typeof rows)=>{rows=v;}};
}
test('inbox uses exact session and own cohort with bounded keyset and no customer identifiers',async()=>{
  const t=fixture();
  const result=await t.service.list(actor,{after:null});
  assert.equal(result.items.length,30);
  assert.deepEqual(result.next,{offerId:id(71),revision:1});
  assert.equal(result.items[0].state,'pending');
  assert.deepEqual(result.items[0].offer.compensation,{grossCallOutKopecks:200000,performerCommissionKopecks:10000,performerNetCallOutKopecks:190000});
  assert.equal(Object.hasOwn(result.items[0].offer,'customerId'),false);
  assert.equal(Object.hasOwn(result.items[0].offer,'pricingSnapshotId'),false);
  assert.deepEqual(t.calls[0].params,[sha256(actor.bearer),actor.id]);
  assert.match(t.calls[1].sql,/g.performer_id=\$1/);
  assert.deepEqual(t.calls[1].params,[actor.id,null,null,31]);
  t.setRows([row(70)]);
  const last=await t.service.list(actor,{after:result.next});
  assert.equal(last.next,null);
  assert.deepEqual(t.calls[4].params,[actor.id,id(71),1,31]);
});
test('inbox denies revoked session, disabled feature, malformed cursor and mismatched row scope',async()=>{
  const t=fixture();
  await assert.rejects(t.service.list(actor,{after:null,performerId:id(99)}),{status:400});
  await assert.rejects(t.service.list(actor,{after:{offerId:id(1),revision:0}}),{status:400});
  t.setLive(false);await assert.rejects(t.service.list(actor,{after:null}),{status:401});
  t.setLive(true);t.setEnabled(false);await assert.rejects(t.service.list(actor,{after:null}),{status:409});
  t.setEnabled(true);
  t.setRows([{...row(100),performer_id:id(99)}]);
  await assert.rejects(t.service.list(actor,{after:null}),{status:409});
});
