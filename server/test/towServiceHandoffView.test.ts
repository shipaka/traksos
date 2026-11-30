import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeConsent,decodeEta,grantAction,revokeAction,estimateAction,confirmHandoffAction } from '../../web/src/screens/towServiceHandoffView.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const booking=id(1),tow=id(2),center=id(3),recipient=id(4),request=id(5);
const path='/api/bookings/'+booking+'/tow-handoff/'+tow;
const consent={bookingId:booking,towOrderId:tow,centerId:center,recipientId:recipient,scopeHash:'a'.repeat(64),activeDecision:null};
const time='2026-12-01T12:00:00.000Z',observed='2026-12-01T10:00:00.000Z';
const eta={bookingId:booking,towOrderId:tow,revision:1,
  eta:{estimatedArrivalAt:time,observedAt:observed,guaranteed:false,elapsed:false},receipt:null};

test('owner consent is scoped to the exact booking, tow and center; no implicit grant',()=>{
  const c=decodeConsent(consent,booking,tow,center);
  assert.throws(()=>decodeConsent(consent,booking,tow,id(8)));
  assert.throws(()=>decodeConsent({...consent,phone:'private'},booking,tow,center));
  assert.throws(()=>grantAction(path,c,request,false));
  const action=grantAction(path,c,request,true);
  assert.deepEqual(action.body,{decisionId:request,scopeHash:consent.scopeHash,explicitConsent:true});
  assert.throws(()=>confirmHandoffAction(action,{id:id(7),granted:true}));
  confirmHandoffAction(action,{id:request,granted:true});
  const changed=decodeConsent({...consent,activeDecision:{id:request,matchesScope:false}},booking,tow,center);
  assert.throws(()=>grantAction(path,changed,id(9),true));
  assert.equal(revokeAction(changed).path,'/api/tow-handoff/consent/'+request+'/revoke');
  confirmHandoffAction(revokeAction(changed),{id:request,revoked:true});
});
test('ETA cannot promise delivery, imply receipt, or use another booking',()=>{
  const v=decodeEta(eta,booking,tow);
  assert.equal(v.eta?.guaranteed,false);
  assert.throws(()=>decodeEta(eta,id(9),tow));
  assert.throws(()=>decodeEta({...eta,eta:{...eta.eta,guaranteed:true}},booking,tow));
  assert.throws(()=>decodeEta({...eta,receipt:{receivedAt:time}},booking,tow));
  assert.throws(()=>decodeEta({...eta,revision:0},booking,tow));
  const arrived=decodeEta({...eta,eta:null,receipt:{receivedAt:time}},booking,tow);
  assert.throws(()=>estimateAction(path,arrived,request,time));
});
test('ETA action keeps exact request and revision; malformed success is unknown',()=>{
  const v=decodeEta(eta,booking,tow);
  const action=estimateAction(path,v,request,time);
  assert.deepEqual(action.body,{requestId:request,expectedRevision:1,estimatedArrivalAt:time});
  assert.throws(()=>confirmHandoffAction(action,{revision:1,observedAt:observed}));
  assert.throws(()=>confirmHandoffAction(action,null));
  confirmHandoffAction(action,{revision:2,observedAt:observed});
  assert.equal(estimateAction(path,v,request,null).body.estimatedArrivalAt,null);
});
