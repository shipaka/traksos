import test from 'node:test';
import assert from 'node:assert/strict';
import type { Queryable } from '../src/db/index.ts';
import type { DefectOrganizationAuthorizer, DefectOrganizationGrant } from '../src/services/fleetOrganizationDefectRead.ts';
import { FleetDefectContinuityRead, type DefectContinuitySource } from '../src/services/fleetDefectContinuityRead.ts';
import { createDefectSheet,confirmDefectSheet,reviseDefectSheet } from '../src/domain/fleetDefectSheet.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actorId=id(1),organizationId=id(2),vehicleId=id(3),ownerId=id(4),sheetId=id(5);
const scope={actorId,organizationId,vehicleId,ownerId,sheetId,membershipId:id(6),vehicleScopeId:id(7)};
const request={actor:{id:actorId,phone:'',name:null,roles:['client'],status:'active',owner_id:null},organizationId,vehicleId};
const grant:DefectOrganizationGrant={actorId,organizationId,vehicleId,legacyOwnerId:ownerId,
  membershipId:id(6),vehicleScopeId:id(7),canReadDefectSheets:true};
const t='2026-12-01T10:00:00Z',now='2026-12-02T10:00:00Z';
const access={actorId,ownerId,vehicleId,canEdit:true,canConfirm:true};
const a=createDefectSheet(sheetId,{observedAt:t,outcome:'defects_recorded',
  defects:[{id:'d1',component:'Узел',description:'Замечание'}]},access,t);
const b=confirmDefectSheet(a,1,'Проверено',access,t);
const c=reviseDefectSheet(b,2,{observedAt:t,outcome:'no_defects_observed',defects:[]},access,t);
const d=confirmDefectSheet(c,3,'Проверено',access,t);
function fixture(o:{denied?:boolean;foreign?:boolean;missing?:boolean;gap?:boolean;changed?:boolean;
  missingCoverage?:boolean;duplicateCoverage?:boolean;sourceChanged?:boolean;incomplete?:boolean;
  revoked?:boolean;oversize?:boolean}={}) {
  let queries=0,auths=0,histories=0;
  const q={query:async(sql:string,p:unknown[])=>{
    assert.match(sql,/organization_id/);assert.deepEqual(p,[sheetId,organizationId,vehicleId,ownerId]);
    queries++;
    const rows=[a,b,c,d].map(snapshot=>({revision:snapshot.revision,snapshot}));
    if(o.oversize)return Array.from({length:101},()=>rows[0]);
    if(o.missing)return [];
    if(o.gap)return rows.slice(0,2);
    if(o.changed&&queries>1)return rows.slice(0,3);
    return rows;
  },one:async()=>({head_revision:4})} as Queryable;
  const authorizer:DefectOrganizationAuthorizer={withAccess:async(_r,fn)=>fn(q,grant)};
  const source:DefectContinuitySource={
    authorize:async(tx,s)=>{
      assert.equal(tx,q);assert.deepEqual(s,scope);auths++;
      return {scope:o.foreign?{...scope,vehicleId:id(99)}:scope,
        allowed:!o.denied&&!(o.revoked&&auths>1),authorityStamp:'a1'};
    },
    history:async(tx,s,head,revs)=>{
      assert.equal(tx,q);assert.deepEqual(s,scope);assert.equal(head,4);assert.deepEqual(revs,[2,4]);histories++;
      const entries=[{revision:2,complete:!o.incomplete,events:[]},{revision:4,complete:true,events:[]}];
      return {scope,headRevision:4,authorityStamp:'a1',sourceStamp:o.sourceChanged&&histories>1?'s2':'s1',
        linksComplete:true,links:[],followups:o.missingCoverage?entries.slice(0,1):
          o.duplicateCoverage?[entries[0],entries[0]]:entries};
    },
  };
  const service=new FleetDefectContinuityRead(authorizer,source,()=>new Date(now));
  return {read:()=>service.read(request,sheetId),counts:()=>[queries,auths,histories]};
}
test('full scoped inventory preserves omitted old defect and returns minimal DTO',async()=>{
  const f=fixture(),r=await f.read();
  assert.equal(r.scope,'single_sheet_history');assert.equal(r.headRevision,4);
  assert.equal(r.items[0]?.status,'unresolved');assert.equal(r.items[0]?.omittedFromLatestConfirmed,true);
  assert.equal('occurrences' in r.items[0]!,false);assert.equal('authorityStamp' in r,false);
  assert.deepEqual(f.counts(),[2,2,2]);
});
test('independent history permission required before reading rows',async()=>{
  for(const o of [{denied:true},{foreign:true}]){
    const f=fixture(o);await assert.rejects(f.read(),{status:403});assert.deepEqual(f.counts(),[0,1,0]);
  }
});
test('missing, gapped or oversized inventory not reported as complete',async()=>{
  await assert.rejects(fixture({missing:true}).read(),{status:404});
  await assert.rejects(fixture({gap:true}).read(),{status:409});
  await assert.rejects(fixture({oversize:true}).read(),{status:409});
});
test('exact followup coverage requires every confirmed revision once',async()=>{
  await assert.rejects(fixture({missingCoverage:true}).read(),{status:409});
  await assert.rejects(fixture({duplicateCoverage:true}).read(),{status:409});
});
test('known incomplete events remain visible as incomplete',async()=>{
  const r=await fixture({incomplete:true}).read();
  assert.equal(r.historyComplete,false);assert.equal(r.items[0]?.status,'history_unavailable');
});
test('changed inventory or evidence source prevents release',async()=>{
  await assert.rejects(fixture({changed:true}).read(),{status:409});
  await assert.rejects(fixture({sourceChanged:true}).read(),{status:409});
});
test('revoked historical permission before release denies response',async()=>{
  await assert.rejects(fixture({revoked:true}).read(),{status:403});
});
