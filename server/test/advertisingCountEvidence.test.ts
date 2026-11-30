import {test} from 'node:test';
import assert from 'node:assert/strict';
import {aggregateAdvertisingCountEvidence as aggregate} from '../src/domain/advertisingCountEvidence.ts';

const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const campaign=id(100);
const visit=(n:number,s:number|null,bucket=campaign)=>({
  bucket,metric:'visits',eventId:id(n),subjectId:s===null?null:id(s),
});
const complete=(bucket:string,metric:string)=>({bucket,metric});
const empty={visits:null,registrations:null,submittedOrders:null,paidOrders:null};

test('counts canonical events once and independently counts recurring subjects',()=>{
  const e=visit(1,11);
  const result=aggregate({campaignIds:[campaign],events:[e,e,visit(2,11),visit(3,12),
    {...e,metric:'registrations'}],complete:[complete(campaign,'visits'),complete(campaign,'registrations')]});
  assert.deepEqual(result,{counts:[{bucket:campaign,...empty,visits:3,registrations:1}],
    distinctSubjects:[{bucket:campaign,...empty,visits:2,registrations:1}]});
  assert.equal(JSON.stringify(result).includes(id(11)),false);
});

test('explicit completeness distinguishes zero from unknown or partial observations',()=>{
  const result=aggregate({campaignIds:[campaign,id(101)],events:[visit(1,11)],
    complete:[complete(campaign,'paidOrders'),complete('direct','registrations')]});
  assert.deepEqual(result,{counts:[{bucket:campaign,...empty,paidOrders:0},
    {bucket:'direct',...empty,registrations:0}],
    distinctSubjects:[{bucket:campaign,...empty,paidOrders:0},{bucket:'direct',...empty,registrations:0}]});
});

test('missing identity preserves complete event counts but invalidates subject coverage',()=>{
  const result=aggregate({campaignIds:[campaign],events:[visit(1,null),visit(2,12)],
    complete:[complete(campaign,'visits')]});
  assert.deepEqual(result,{counts:[{bucket:campaign,...empty,visits:2}],
    distinctSubjects:[{bucket:campaign,...empty}]});
});

test('same event cannot be attributed to different buckets or subjects',()=>{
  for(const events of [[visit(1,11),visit(1,11,'direct')],
    [visit(1,11),visit(1,12)],[visit(1,null),visit(1,11)]]){
    assert.throws(()=>aggregate({campaignIds:[campaign],events,complete:[]}),/Conflicting advertising event/);
  }
});

test('reject malformed inputs, unregistered buckets and duplicate completeness',()=>{
  for(const input of [
    {campaignIds:[campaign,campaign],events:[],complete:[]},
    {campaignIds:[],events:[visit(1,11)],complete:[]},
    {campaignIds:[],events:[],complete:[complete(campaign,'visits')]},
    {campaignIds:[campaign],events:[],complete:[complete(campaign,'visits'),complete(campaign,'visits')]},
    {campaignIds:[campaign],events:[{...visit(1,11),email:'private'}],complete:[]},
    {campaignIds:[campaign],events:[{...visit(1,11),subjectId:'phone'}],complete:[]},
    {campaignIds:[campaign],events:[{...visit(1,11),metric:'revenue'}],complete:[]},
  ])assert.throws(()=>aggregate(input),/advertising/i);
  assert.deepEqual(aggregate({campaignIds:[campaign],events:[],complete:[]}),{counts:[],distinctSubjects:[]});
});
