import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { TechRevisionStore, parseTechRevisionCommand, type TechRevisionAuthority } from '../src/services/techRevisionStore.ts';

const actor={userId:'editor-1',sessionId:'session-1'};
const submit={documentId:'scania-driver',eventId:'event-1',revisionId:'r1',expectedSequence:0,
  kind:'submit',predecessorId:null,change:'initial',sourceRef:'source-1',sourceEdition:'edition 1',
  sourceReviewedOn:'2026-11-18',metadataDigest:'a'.repeat(64),rightsMode:'link_only',
  rightsEvidenceRef:'rights-1',severity:'editorial',summary:'Source link'};
function fixture(allow:TechRevisionAuthority['authorize']=async()=>true){
  const rows:{sequence:number;event:any;command:any}[]=[];
  let writes=0, reads=0;
  const q={
    async one(sql:string){
      if(sql.includes('clock_timestamp')) return {ms:'1796140800000'};
      if(sql.includes('count(*)')) return {n:String(rows.length),bytes:'0'};
      throw new Error('unexpected one '+sql);
    },
    async query(sql:string,params:unknown[]=[]){
      if(sql.includes('pg_advisory_xact_lock')) return [];
      if(sql.includes('order by sequence')) {reads++;return rows.slice();}
      if(sql.includes('insert into tech_revision_events')){
        writes++;
        rows.push({sequence:Number(params[1]),event:JSON.parse(String(params[3])),command:JSON.parse(String(params[4]))});
        return [];
      }
      throw new Error('unexpected query '+sql);
    },
  } as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  return {store:new TechRevisionStore(db,{authorize:allow}),rows,counts:()=>({writes,reads})};
}
test('strict command refuses client-supplied actor or time',()=>{
  assert.throws(()=>parseTechRevisionCommand({...submit,actorId:'fake'}));
  assert.throws(()=>parseTechRevisionCommand({...submit,atMs:1}));
});
test('append and exact replay are stable; changed payload and different actor rejected',async()=>{
  const f=fixture();
  assert.deepEqual(await f.store.append(actor,submit),{eventId:'event-1',sequence:1,replayed:false});
  assert.deepEqual(await f.store.append(actor,submit),{eventId:'event-1',sequence:1,replayed:true});
  await assert.rejects(f.store.append(actor,{...submit,summary:'Changed'}));
  await assert.rejects(f.store.append({...actor,userId:'editor-2'},submit));
  assert.equal(f.counts().writes,1);
});
test('revoked authority blocks retry before history read',async()=>{
  let allowed=true;
  const f=fixture(async()=>allowed);
  await f.store.append(actor,submit);
  const before=f.counts();
  allowed=false;
  await assert.rejects(f.store.append(actor,submit));
  assert.deepEqual(f.counts(),before);
});
test('stale version and publish without independent reviews fail without append',async()=>{
  const f=fixture();
  await f.store.append(actor,submit);
  await assert.rejects(f.store.append(actor,{...submit,eventId:'event-2',revisionId:'r2'}));
  await assert.rejects(f.store.append(actor,{documentId:submit.documentId,eventId:'event-2',
    revisionId:'r1',expectedSequence:1,kind:'publish'}));
  assert.equal(f.counts().writes,1);
});
test('unknown document and corrupt stored event fail closed',async()=>{
  const f=fixture();
  await assert.rejects(f.store.append(actor,{...submit,documentId:'unknown-document'}));
  assert.equal(f.counts().reads,0);
  await f.store.append(actor,submit);
  f.rows[0]!.event.summary='tampered';
  await assert.rejects(f.store.append(actor,submit));
  assert.equal(f.counts().writes,1);
});
test('two independent approvals allow publish through authorized transaction',async()=>{
  const f=fixture();
  await f.store.append(actor,submit);
  const base={documentId:submit.documentId,revisionId:'r1'};
  await f.store.append({...actor,userId:'technical-1'},{...base,eventId:'event-2',expectedSequence:1,
    kind:'review',decision:'approve',reviewType:'technical',evidenceRef:'tech-proof'});
  await f.store.append({...actor,userId:'rights-1'},{...base,eventId:'event-3',expectedSequence:2,
    kind:'review',decision:'approve',reviewType:'rights',evidenceRef:'rights-proof'});
  await f.store.append({...actor,userId:'publisher-1'},{...base,eventId:'event-4',expectedSequence:3,kind:'publish'});
  assert.equal(f.counts().writes,4);
});
