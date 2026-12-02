import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db,Queryable } from '../src/db/index.ts';
import type { AuthUser } from '../src/http/router.ts';
import { TrakBotService } from '../src/services/trakbot.ts';
import { publishCandidate } from '../src/domain/sharedDtcPublish.ts';
import { dtcRevision,dtcIdentity,publishedDtc,buildDriverDtcSnapshot,type DtcContent,type PublishedDtc } from '../src/domain/sharedDtcCatalog.ts';
import { searchTechBaseDtc } from '../src/http/techBaseDtcRoutes.ts';

const scoped:DtcContent={
  protocol:'J1939',make:'SITRAK',ecu:JSON.stringify(['TEST ECU','SCOPE-SHA256:'+'A'.repeat(64)]),code:'171:20',
  title_en:'Synthetic',title_ru:'Тестовая запись',detail_en:null,detail_ru:null,
  source_url:'https://example.invalid/manual',source_license:'test',review_state:'approved',applicability:[]
};
const plain:DtcContent={...scoped,ecu:'TEST ECU'};
function published(d:DtcContent):PublishedDtc{return {...d,id:dtcIdentity(d),revision:dtcRevision(d),audience:'driver'};}
const approval=(d:DtcContent)=>({content_sha256:dtcRevision(d),audience:'driver' as const,permission_basis:'synthetic'});
const joined=(d:DtcContent)=>({...d,...approval(d),applicability_id:null});

test('generic publication refuses scoped records before any write, even without applicability rows',async()=>{
  const writes:string[]=[];
  const row={...scoped,review_state:'unverified'};
  const q={one:async(sql:string)=>sql.includes('from diagnostic_code_review_log')?{canonical_protocol:row.protocol,canonical_make:row.make,canonical_ecu:row.ecu,canonical_code:row.code}:sql.includes('from diagnostic_codes')?row:null,
    query:async(sql:string)=>{writes.push(sql);return [];}} as unknown as Queryable;
  const db={tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const input={candidateId:'a'.repeat(64),publisher:'test',reason:'synthetic',audience:'driver' as const,permissionBasis:'test',applicability:[]};
  await assert.rejects(()=>publishCandidate(db,input),/exact ECU publication gate/);
  await assert.rejects(()=>publishCandidate(db,input,true),/exact ECU publication gate/);
  assert.equal(writes.length,0);
});
test('TechBase route omits a scoped row even if it is incorrectly marked approved with a valid content revision',async()=>{
  const db={query:async()=>[joined(scoped),joined(plain)]} as unknown as Queryable;
  const r=await searchTechBaseDtc(db,['driver'],new URLSearchParams('code=171%3A20'));
  assert.equal(r.total,1);
  assert.equal(r.records[0].ecu,plain.ecu);
  assert.equal(publishedDtc(scoped,approval(scoped),['driver']),null);
});
test('legacy technician search excludes scoped markers both in SQL and returned rows',async()=>{
  let sql='';
  const db={query:async(q:string)=>{sql=q;return [plain,scoped,{...scoped,ecu:scoped.ecu.toLowerCase()}];}} as unknown as Db;
  const service=new TrakBotService(db);
  const r=await service.expertLookup({id:'synthetic',roles:['admin']} as AuthUser,'171');
  assert.match(sql,/SCOPE-SHA256:/);
  assert.match(sql,/diagnostic_code_review_log/);
  assert.deepEqual(r.items,[plain]);
});
test('offline export excludes scoped, unapproved, stale, wrong-id and non-driver projections',()=>{
  const good=published(plain);
  const stale={...good,title_ru:'Изменено'};
  const candidate=published({...plain,review_state:'unverified'});
  const wrongId={...good,id:'incorrect'};
  const master:PublishedDtc={...good,audience:'master'};
  const snapshot=buildDriverDtcSnapshot([published(scoped),stale,candidate,wrongId,master,good]);
  assert.deepEqual(JSON.parse(snapshot.payload).records,[good]);
});
