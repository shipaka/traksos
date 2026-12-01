import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { TECHBASE_CATALOG } from '../src/domain/techbase.ts';
import { techLinkDigest, TechRevisionReadGate } from '../src/services/techRevisionReadGate.ts';

const actor={userId:'reader-1',sessionId:'session-1'};
const doc=TECHBASE_CATALOG.find(d=>d.id==='scania-driver')!;
const master=TECHBASE_CATALOG.find(d=>d.audience==='master')!;
type FixtureRow={sequence:number;command:Record<string,unknown>;event:Record<string,unknown>};
function history(document=doc,digest=techLinkDigest(document)):FixtureRow[]{
  const base={documentId:document.id,revisionId:'r1'};
  const commands=[
    {...base,eventId:'e1',expectedSequence:0,kind:'submit',predecessorId:null,change:'initial',
      sourceRef:'source-1',sourceEdition:'edition 1',sourceReviewedOn:document.reviewedOn,
      metadataDigest:digest,rightsMode:'link_only',rightsEvidenceRef:'rights-1',
      severity:'editorial',summary:'Reviewed source link'},
    {...base,eventId:'e2',expectedSequence:1,kind:'review',decision:'approve',reviewType:'technical',evidenceRef:'tech-proof'},
    {...base,eventId:'e3',expectedSequence:2,kind:'review',decision:'approve',reviewType:'rights',evidenceRef:'rights-proof'},
    {...base,eventId:'e4',expectedSequence:3,kind:'publish'},
  ];
  return commands.map((command,i)=>{
    const {expectedSequence,...fields}=command;
    return {sequence:i+1,command,event:{...fields,sequence:i+1,actorId:'staff-'+i,atMs:1796140800000}};
  });
}
function fixture(rows=history(),initialRoles:readonly string[]|null=['client'],rights=true){
  let reads=0,authorizations=0;
  let roles=initialRoles;
  const q={
    async one(sql:string){
      if(sql.includes('count(*)')) return {n:String(rows.length),bytes:'1000'};
      throw new Error('unexpected one');
    },
    async query(sql:string){
      if(sql.includes('pg_advisory_xact_lock'))return [];
      if(sql.includes('order by sequence')){reads++;return rows;}
      throw new Error('unexpected query');
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const gate=new TechRevisionReadGate(db,{
    roles:async()=>roles,
    authorizeCurrent:async()=>{authorizations++;return rights;}
  });
  return {gate,counts:()=>({reads,authorizations}),setRoles:(v:readonly string[]|null)=>{roles=v;}};
}
test('exact approved current link and existing audience can be served without audit details',async()=>{
  const f=fixture();
  const result=await f.gate.read(actor,doc.id);
  assert.deepEqual(result,{document:doc,revisionId:'r1',sequence:4});
  assert.equal(f.counts().authorizations,1);
  assert.notEqual(result?.document,doc);
});
test('digest binds every displayed field including URL, warning and role',()=>{
  assert.notEqual(techLinkDigest({...doc,url:'https://example.org/changed'}),techLinkDigest(doc));
  assert.notEqual(techLinkDigest({...doc,warning:'changed'}),techLinkDigest(doc));
  assert.notEqual(techLinkDigest({...doc,audience:'master'}),techLinkDigest(doc));
});
test('missing history, pending submission or changed digest never falls back to static link',async()=>{
  for(const rows of [[],history().slice(0,1),history(doc,'f'.repeat(64))]){
    const f=fixture(rows);
    assert.equal(await f.gate.read(actor,doc.id),null);
    assert.equal(f.counts().authorizations,0);
  }
});
test('withdrawn revision is not served',async()=>{
  const rows=history();
  const command={documentId:doc.id,revisionId:'r1',eventId:'e5',expectedSequence:4,
    kind:'withdraw',severity:'safety_critical',summary:'Withdrawn',evidenceRef:'withdraw-proof'};
  const {expectedSequence,...fields}=command;
  rows.push({sequence:5,command,event:{...fields,sequence:5,actorId:'staff-4',atMs:1796140800000}});
  assert.equal(await fixture(rows).gate.read(actor,doc.id),null);
});
test('foreign audience or revoked session denied before reading history',async()=>{
  const f=fixture(history(master));
  assert.equal(await f.gate.read(actor,master.id),null);
  f.setRoles(null);
  assert.equal(await f.gate.read(actor,doc.id),null);
  assert.equal(f.counts().reads,0);
});
test('current rights must be explicitly confirmed; corrupt history fails closed',async()=>{
  assert.equal(await fixture(history(),['client'],false).gate.read(actor,doc.id),null);
  const rows=history();rows[0]!.event.atMs=-1;
  await assert.rejects(fixture(rows).gate.read(actor,doc.id));
});
test('session revoked during current-rights check cannot receive result',async()=>{
  const rows=history();
  let calls=0;
  const q={one:async()=>({n:'4',bytes:'1000'}),query:async(sql:string)=>sql.includes('order by sequence')?rows:[]} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const gate=new TechRevisionReadGate(db,{roles:async()=>++calls===1?['client']:null,authorizeCurrent:async()=>true});
  assert.equal(await gate.read(actor,doc.id),null);
});
