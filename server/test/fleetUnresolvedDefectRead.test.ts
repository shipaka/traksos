import test from 'node:test';
import assert from 'node:assert/strict';
import type { Queryable } from '../src/db/index.ts';
import type { DefectOrganizationAuthorizer, DefectOrganizationGrant } from '../src/services/fleetOrganizationDefectRead.ts';
import { FleetUnresolvedDefectRead, type DefectFollowupSource } from '../src/services/fleetUnresolvedDefectRead.ts';
import { createDefectSheet, confirmDefectSheet } from '../src/domain/fleetDefectSheet.ts';
const id = (n:number) => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actorId=id(1), organizationId=id(2), vehicleId=id(3), ownerId=id(4), sheetId=id(5);
const request = { actor:{id:actorId,phone:'',name:null,roles:['client'],status:'active',owner_id:null},organizationId,vehicleId };
const grant:DefectOrganizationGrant={actorId,organizationId,vehicleId,legacyOwnerId:ownerId,
  membershipId:id(6),vehicleScopeId:id(7),canReadDefectSheets:true};
const scope={actorId,organizationId,vehicleId,ownerId,membershipId:id(6),vehicleScopeId:id(7),sheetId,revision:2};
const time='2026-12-01T10:00:00Z';
const access={actorId,ownerId,vehicleId,canEdit:true,canConfirm:true};
const sheet=confirmDefectSheet(createDefectSheet(sheetId,{observedAt:time,outcome:'defects_recorded',
  defects:[{id:'d1',component:'Узел',description:'Замечание'}]},access,time),1,'Подтверждено',access,time);
function fixture(options:{latest?:number; headChanged?:boolean; denied?:boolean; historyAllowed?:boolean;
  incomplete?:boolean; stampChanged?:boolean; wrongScope?:boolean; missing?:boolean}={}) {
  let reads=0, sourceReads=0; const params:unknown[][]=[];
  const q = { query:async()=>[], one:async(_sql:string,p:unknown[])=>{
    params.push(p); reads++;
    return options.missing?null:{snapshot:sheet,revision:2,
      latest_revision:options.headChanged && reads>1?3:(options.latest??2)};
  }} as Queryable;
  const authorizer:DefectOrganizationAuthorizer={withAccess:async(_request,fn)=>
    fn(q,{...grant,canReadDefectSheets:!options.denied})};
  const source:DefectFollowupSource={read:async(tx,s)=>{
    assert.equal(tx,q); assert.deepEqual(s,scope); sourceReads++;
    return {scope:options.wrongScope?{...scope,vehicleId:id(99)}:scope,allowed:true,
      historyAllowed:options.historyAllowed??false,authorityStamp:'a1',
      sourceStamp:options.stampChanged&&sourceReads>1?'v2':'v1',complete:!options.incomplete,events:[]};
  }};
  const service=new FleetUnresolvedDefectRead(authorizer,source,()=>new Date('2026-12-02T10:00:00Z'));
  return {read:()=>service.read(request,sheetId,2),params,counts:()=>[reads,sourceReads]};
}
test('exact canonical scope, two reads and minimal single-revision DTO',async()=>{
  const f=fixture(), result=await f.read();
  assert.deepEqual(f.params,[[sheetId,organizationId,vehicleId,ownerId,2],[sheetId,organizationId,vehicleId,ownerId,2]]);
  assert.deepEqual(f.counts(),[2,2]); assert.equal(result.scope,'single_confirmed_revision');
  assert.equal(result.items[0]?.status,'unresolved'); assert.equal('history' in result.items[0]!,false);
  assert.equal('ownerId' in result,false);
});
test('base permission denies before any query',async()=>{
  const f=fixture({denied:true}); await assert.rejects(f.read(),{status:403}); assert.deepEqual(f.counts(),[0,0]);
});
test('historical revision requires separate permission and is visibly historical',async()=>{
  await assert.rejects(fixture({latest:3}).read(),{status:403});
  const result=await fixture({latest:3,historyAllowed:true}).read();
  assert.equal(result.historical,true); assert.equal(result.latestRevision,3);
});
test('unknown evidence is not silently treated as a clean inspection',async()=>{
  const result=await fixture({incomplete:true}).read();
  assert.equal(result.historyComplete,false); assert.equal(result.items[0]?.status,'history_unavailable');
});
test('changed head or source stamp denies stale release',async()=>{
  await assert.rejects(fixture({headChanged:true}).read(),{status:409});
  await assert.rejects(fixture({stampChanged:true}).read(),{status:409});
});
test('foreign provider scope or missing sheet fails closed',async()=>{
  await assert.rejects(fixture({wrongScope:true}).read(),{status:403});
  await assert.rejects(fixture({missing:true}).read(),{status:404});
});
