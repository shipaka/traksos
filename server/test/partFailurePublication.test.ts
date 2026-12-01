import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {PartFailurePublication,validateFailurePublication} from '../src/services/partFailurePublication.ts';
import {PartFailurePolicyReport,type ApprovedFailureReport} from '../src/services/partFailurePolicyReport.ts';

const actor:AuthUser={id:'00000000-0000-4000-8000-000000000001',phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const scope='00000000-0000-4000-8000-000000000002';
const approved:ApprovedFailureReport={id:'r1',policy:{part:{manufacturerId:'m',articleId:'a',variantId:'v'},metric:'days',
  threshold:90,installedFrom:'2025-01-01',installedBefore:'2025-02-01',asOf:'2025-06-01'}};
const unavailable={status:'unavailable',report:null} as const;
function fixture(){
  let stored:Record<string,unknown>|null=null,rev='grant1',computes=0,overlap=false,locked=false;
  const q:Queryable={
    async query<T>(sql:string){if(sql.includes('pg_advisory_xact_lock'))locked=true;return [] as T[];},
    async one<T>(sql:string,params:unknown[]=[]){
      assert.equal(locked,true);
      if(sql.startsWith('select publication_id,actor_id'))return (stored&&params[1]===stored.report_id?stored:null) as T|null;
      if(sql.includes('installed_from <'))return (overlap?{publication_id:'existing'}:null) as T|null;
      if(sql.includes('insert into')){
        stored={report_id:params[1],publication_id:params[2],actor_id:params[3],policy_hash:params[4],access_revision:params[5],state:'reserved',result:null};
        return {publication_id:params[2]} as T;
      }
      if(sql.includes('update fleet_part_failure_publications')){
        assert.ok(stored);stored.state='published';stored.result=JSON.parse(String(params[3]));
        return {result:stored.result} as T;
      }
      throw Error('unexpected SQL');
    }
  };
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){locked=false;try{return await fn(q);}finally{locked=false;}},
    async exec(){throw Error('unexpected exec');},async close(){}};
  const pub=new PartFailurePublication(db,{authorize:async(conn)=>{assert.equal(conn,q);assert.equal(locked,true);return rev;}});
  const compute=async()=>{assert.equal(locked,false);computes++;return unavailable;};
  return {pub,compute,count:()=>computes,rev:(v:string)=>{rev=v;},overlap:()=>{overlap=true;}};
}
test('existing policy catalog replays immutable result without recomputation',async()=>{
  const f=fixture(),service=new PartFailurePolicyReport([approved],{read:f.compute},f.pub);
  assert.deepEqual(await service.read(actor,scope,'r1'),{reportId:'r1',...unavailable});
  assert.deepEqual(await service.read(actor,scope,'r1'),{reportId:'r1',...unavailable});
  assert.equal(f.count(),1);
});
test('failed computation consumes reservation; no implicit retry',async()=>{
  const f=fixture();
  await assert.rejects(f.pub.publish(actor,scope,approved,async()=>{throw Error('source down');}),/source down/);
  await assert.rejects(f.pub.publish(actor,scope,approved,f.compute),{status:409});
  assert.equal(f.count(),0);
});
test('revocation blocks finalization and replay, policy revision cannot reuse ID',async()=>{
  const f=fixture();
  await assert.rejects(f.pub.publish(actor,scope,approved,async()=>{f.rev('grant2');return unavailable;}),{status:403});
  await assert.rejects(f.pub.publish(actor,scope,approved,f.compute),{status:403});
  const other=fixture();await other.pub.publish(actor,scope,approved,other.compute);
  await assert.rejects(other.pub.publish(actor,scope,{...approved,policy:{...approved.policy,threshold:91}},other.compute),{status:403});
  other.rev('grant2');await assert.rejects(other.pub.publish(actor,scope,approved,other.compute),{status:403});
});
test('overlap and non-owner blocked before computation',async()=>{
  const f=fixture();f.overlap();
  await assert.rejects(f.pub.publish(actor,scope,approved,f.compute),{status:403});
  await assert.rejects(f.pub.publish({...actor,roles:['driver']},scope,approved,f.compute),{status:403});
  assert.equal(f.count(),0);
});
test('stored result rejects identifiers, inconsistent counts and wrong policy',()=>{
  const p=approved.policy;
  assert.throws(()=>validateFailurePublication({...unavailable,vehicleId:'secret'},p),{status:409});
  const report={...p,confirmedInstallations:3,earlyFailure:1,reachedThreshold:1,pendingFollowup:0,unknownOutcome:1,
    excludedUnconfirmed:0,earlyFailureCauses:null,observedBounds:{minimumNumerator:1,maximumNumerator:2,denominator:3}};
  assert.deepEqual(validateFailurePublication({status:'available',report},p),{status:'available',report});
  assert.throws(()=>validateFailurePublication({status:'available',report:{...report,unknownOutcome:0}},p),{status:409});
  assert.throws(()=>validateFailurePublication({status:'available',report:{...report,threshold:91}},p),{status:409});
});
