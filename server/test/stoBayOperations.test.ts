import test from 'node:test';
import assert from 'node:assert/strict';
import {fitsBayPlan,parseBayCommand} from '../src/domain/stoBayOperations.ts';
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const scope={organizationId:id,centerId:id,periodId:id},req={...scope,requestId:id};
test('bay label and strict scope, no forged actor',()=>{
  assert.equal(parseBayCommand({...req,kind:'create',label:' Пост 1 '}).kind,'create');
  assert.throws(()=>parseBayCommand({...req,kind:'create',label:' '}));
  assert.throws(()=>parseBayCommand({...req,kind:'create',label:'Пост',actorId:id}));
});
test('external occupation and exact observation fence',()=>{
  const obs={...req,kind:'observe',bayId:id,expectedObservationId:null,state:'occupied',bookingId:null};
  assert.equal(parseBayCommand(obs).kind,'observe');
  assert.throws(()=>parseBayCommand({...obs,state:'free',bookingId:id}));
  assert.throws(()=>parseBayCommand({...obs,expectedObservationId:'old'}));
  assert.throws(()=>parseBayCommand({...obs,observedAt:'2026-12-01'}));
});
test('plan duration and legal epoch window',()=>{
  const from='2026-12-01T10:00:00.000Z',until='2026-12-01T12:00:00.000Z';
  const p={...req,kind:'plan',bayId:id,bookingId:id,from,until};
  assert.equal(parseBayCommand(p).kind,'plan');
  assert.throws(()=>parseBayCommand({...p,until:from}));
  assert.throws(()=>parseBayCommand({...p,until:'2026-12-03T12:00:00.000Z'}));
  const now=new Date('2026-12-01T09:00:00Z'),created=new Date('2026-12-01T08:00:00Z');
  assert.equal(fitsBayPlan(from,until,now,created,null),true);
  assert.equal(fitsBayPlan(from,until,now,created,new Date('2026-12-01T11:00:00Z')),false);
  assert.equal(fitsBayPlan(from,until,new Date(until),created,null),false);
  assert.equal(fitsBayPlan(from,until,now,new Date(until),null),false);
});
test('cancel requires reason and existing scoped plan',()=>{
  assert.equal(parseBayCommand({...scope,kind:'cancel',planId:id,reason:'Перенос'}).kind,'cancel');
  assert.throws(()=>parseBayCommand({...scope,kind:'cancel',planId:id,reason:' '}));
});
