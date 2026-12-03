import {test} from 'node:test';
import assert from 'node:assert/strict';
import {checkDistantPrice} from '../src/domain/sosDistantPrice.ts';
import {createDistantOfferAuthority,eligibleDistantProfile} from '../src/services/sosDistantOfferEvidence.ts';
import type {DistantOfferTerms} from '../src/domain/sosDistantConsent.ts';
import type {Queryable} from '../src/db/index.ts';

const id=(n:number)=>'11111111-1111-4111-8111-'+String(n).padStart(12,'0');
const terms:DistantOfferTerms={offerId:id(1),orderId:id(2),customerId:id(3),performerId:id(4),
  revision:1,searchGeneration:'12',service:'electric',pricingSnapshotId:id(5),
  callOutTotalKopecks:210000,currency:'RUB',offeredAt:'2026-12-03T08:00:00.000Z',
  expiresAt:'2026-12-03T09:00:00.000Z',arrivalFrom:'2026-12-04T08:00:00.000Z',
  arrivalTo:'2026-12-04T10:00:00.000Z',roadEtaMinutes:null};
const order={service:'electric',client_id:terms.customerId,brand:'MAN',cargo:null,group_trip:false,verified_only:true};
const profile={status:'active',deleted_at:null,roles:['master'],kind:'master',specialties:['electric'],
  paused:false,verification:'approved',brands:{MAN:'good'},extras:null,accepts_group:false};
const price={usualCallOutKopecks:200000,performerCallOutKopecks:200000,clientFeePct:5,offerFloor:.85,offerCeil:1.3};

test('exact canonical corridor and capped client fee; no invented distant surcharge',()=>{
  assert.equal(checkDistantPrice(price,210000),true);
  assert.equal(checkDistantPrice(price,210001),false);
  assert.equal(checkDistantPrice({...price,performerCallOutKopecks:300000},315000),false);
  assert.equal(checkDistantPrice({...price,clientFeePct:NaN},210000),false);
  assert.equal(checkDistantPrice({...price,usualCallOutKopecks:12000000,performerCallOutKopecks:12000000},12500000),true);
});
test('live profile must match specialization, verification, brand and group constraints',()=>{
  assert.equal(eligibleDistantProfile(profile,order,terms),true);
  for(const p of [{...profile,status:'blocked'},{...profile,deleted_at:new Date()},
    {...profile,roles:['client']},{...profile,paused:true},{...profile,specialties:['tyre']},
    {...profile,brands:{MAN:'refuse'}},{...profile,verification:'pending'},
    {...profile,extras:{vacation:true}}])
    assert.equal(eligibleDistantProfile(p,order,terms),false);
  assert.equal(eligibleDistantProfile(profile,{...order,group_trip:true},terms),false);
});
test('adapter refuses absent, withdrawn or changed receipt, blocked profile or missing evidence',async()=>{
  let receipt:unknown={terms},p:unknown=profile,blocked=false,available=true,approved:typeof price|null=price;
  const q={one:async(sql:string)=>{
    if(sql.includes('sos_distant_performer_consents'))return receipt;
    if(sql.includes('from orders'))return order;
    if(sql.includes('join performer_profiles'))return p;
    if(sql.includes('performer_blocks'))return blocked?{blocked:true}:null;
    throw Error('Unexpected SQL');
  }} as unknown as Queryable;
  const a=createDistantOfferAuthority({enabled:async()=>true,lockAvailability:async()=>available,
    readApprovedPrice:async()=>approved});
  const denied={performerEligible:false,pricingSnapshotCurrent:false};
  assert.deepEqual(await a.verifyProposal(q,terms),{performerEligible:true,pricingSnapshotCurrent:true});
  receipt=null;assert.deepEqual(await a.verifyProposal(q,terms),denied);
  receipt={terms:{...terms,revision:2}};assert.deepEqual(await a.verifyProposal(q,terms),denied);
  receipt={terms};p={...profile,paused:true};assert.deepEqual(await a.verifyProposal(q,terms),denied);
  p=profile;blocked=true;assert.deepEqual(await a.verifyProposal(q,terms),denied);
  blocked=false;available=false;assert.deepEqual(await a.verifyProposal(q,terms),denied);
  available=true;approved=null;
  assert.deepEqual(await a.verifyProposal(q,terms),{performerEligible:true,pricingSnapshotCurrent:false});
});
