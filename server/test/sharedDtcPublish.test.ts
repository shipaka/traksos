import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePublication,publishCandidate } from '../src/domain/sharedDtcPublish.ts';
import { dtcRevision,publishedDtc,buildDriverDtcSnapshot,type DtcApplicability } from '../src/domain/sharedDtcCatalog.ts';
import type { Db,Queryable } from '../src/db/index.ts';
const id='a'.repeat(64),key={protocol:'OEM',make:'TEST',ecu:'["ABS","A"]',code:'001'};
const row={...key,title_en:'Synthetic',title_ru:'Тест',detail_en:null,detail_ru:null,source_url:'https://example.invalid/manual',source_license:'test',review_state:'unverified'};
const a:DtcApplicability={id:'a',vehicle_kind:'trailer',vehicle_make:'TEST',vehicle_model:'T1',generation:'',year_from:2020,year_to:2025,component_variant:'A',system_name:'ABS',evidence_url:'https://example.invalid/evidence'};
const input={candidateId:id,publisher:'test',reason:'synthetic review',audience:'driver' as const,permissionBasis:'test only',applicability:[a]};
function fixture(opts:{accepted?:boolean;existing?:boolean;professional?:boolean}={}){
  const writes:string[]=[];
  const q={one:async(sql:string)=>{
    if(sql.includes('from diagnostic_code_review_log'))return opts.accepted===false?null:{canonical_protocol:key.protocol,canonical_make:key.make,canonical_ecu:key.ecu,canonical_code:key.code};
    if(sql.includes('from diagnostic_codes'))return {...row,editorial_master_only:opts.professional===true};
    if(sql.includes('from diagnostic_code_publication'))return opts.existing?{code:'001'}:null;
    return null;
  },query:async(sql:string)=>{writes.push(sql);return sql.includes('returning code')?[{code:'001'}]:[];}} as unknown as Queryable;
  const db={tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  return {db,writes};
}
test('dry run produces exact revision with no writes',async()=>{
  const {db,writes}=fixture();
  const result=await publishCandidate(db,input);
  assert.equal(result.published,false);assert.equal(result.revision,dtcRevision(result.content));assert.equal(writes.length,0);
});
test('unaccepted and already published candidates are refused',async()=>{
  await assert.rejects(publishCandidate(fixture({accepted:false}).db,input),/Accepted candidate/);
  await assert.rejects(publishCandidate(fixture({existing:true}).db,input),/first publication/);
});
test('invalid evidence, year interval and wildcard variant are rejected',()=>{
  for(const assoc of [{...a,evidence_url:'http://example.invalid'},{...a,year_to:null},{...a,component_variant:'*'}])
    assert.throws(()=>normalizePublication({...input,applicability:[assoc]}));
});
test('mismatched revision performs no writes',async()=>{
  const {db,writes}=fixture();await assert.rejects(publishCandidate(db,{...input,expectedRevision:'bad'},true),/revision mismatch/);assert.equal(writes.length,0);
});
test('first publication records same revision used in offline export',async()=>{
  const {db,writes}=fixture();
  const preview=await publishCandidate(db,input);
  const result=await publishCandidate(db,{...input,expectedRevision:preview.revision},true);
  assert.equal(result.published,true);assert.equal(writes.length,4);
  const published=publishedDtc(result.content,{content_sha256:result.revision,audience:'driver',permission_basis:'test'},['driver'])!;
  assert.equal(JSON.parse(buildDriverDtcSnapshot([published]).payload).records[0].revision,result.revision);
});

test('professional editorial content cannot be published to driver audience',async()=>{
  const {db,writes}=fixture({professional:true});
  await assert.rejects(publishCandidate(db,input),/master audience/);
  assert.equal(writes.length,0);
  const plan=await publishCandidate(db,{...input,audience:'master'});
  assert.equal(plan.audience,'master');
});
