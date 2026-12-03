import assert from 'node:assert/strict';
import test from 'node:test';
import {Router,type AuthUser,type AuthedCtx} from '../src/http/router.ts';
import {TECHBASE_CATALOG} from '../src/domain/techbase.ts';
import {TechDocumentSourceService,parseTechDocumentSource} from '../src/services/techDocumentSourceService.ts';
import {registerTechDocumentSourceRoutes} from '../src/http/techDocumentSourceRoutes.ts';
import {sha256} from '../src/util.ts';

const id='00000000-0000-4000-8000-000000000001',token='a'.repeat(43);
const user:AuthUser={id,phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const actor={userId:id,sessionId:sha256(token)};
const doc=TECHBASE_CATALOG.find(d=>d.id==='renault-premium-book')!;
const command={audience:'driver',documentId:doc.id};
function fixture(){
  let current:{document:typeof doc;revisionId:string;sequence:number}|null={document:doc,revisionId:'revision-2',sequence:5};
  let calls=0,policies=0,revoke=false;
  const service=new TechDocumentSourceService({async read(a,d){calls++;assert.deepEqual(a,actor);assert.equal(d,doc.id);return current;}},
    {async authorize(){policies++;return !revoke||policies===1;}});
  return {service,calls:()=>calls,change:(v:typeof current)=>{current=v;},revoke:()=>{revoke=true;}};
}
test('source identity and audience are strict; URLs and personal identifiers not accepted',()=>{
  assert.deepEqual(parseTechDocumentSource(command),command);
  for(const v of [{...command,url:'https://example.com'},{...command,vin:'abc'},
    {...command,documentId:'../other'},{...command,audience:'admin'}])assert.throws(()=>parseTechDocumentSource(v));
});
test('fresh permitted revision disclosed separately from OEM edition and license',async()=>{
  const f=fixture(),r=await f.service.read(actor,user,command);
  assert.equal(r.techbaseRevision,'revision-2');assert.equal(r.recordSequence,5);
  assert.equal(r.link,doc.url);assert.equal(r.documentRevision,null);assert.equal(r.license,null);
  assert.equal(r.vinCompatibility,'unknown');assert.equal(r.ecuCompatibility,'unknown');
  assert.equal('evidenceRef' in r,false);
});
test('withdrawn or changed document cannot expose stale link',async()=>{
  const f=fixture();f.change(null);await assert.rejects(f.service.read(actor,user,command));
  const g=fixture();g.change({document:{...doc,url:'https://example.com'},revisionId:'revision-3',sequence:6});
  await assert.rejects(g.service.read(actor,user,command));
});
test('role mismatch and policy revocation deny current source',async()=>{
  const f=fixture();await assert.rejects(f.service.read(actor,user,{...command,audience:'master'}));assert.equal(f.calls(),0);
  const g=fixture();g.revoke();await assert.rejects(g.service.read(actor,user,command));assert.equal(g.calls(),1);
});
test('route rechecks live bearer after source read and rejects disabled gate',async()=>{
  const r=new Router();let enabled=false,calls=0,auths=0;
  const f=fixture();
  registerTechDocumentSourceRoutes(r,{async authenticate(){return ++auths===1?user:null;}},
    {async read(a,u,c){calls++;return f.service.read(a,u,c);}},{enabled:()=>enabled,async admit(){return true;}});
  const m=r.match('POST','/api/techbase/documents/source')!;
  const c={params:{},query:new URLSearchParams(),headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    user,body:command,rawBody:JSON.stringify(command)} as AuthedCtx;
  await assert.rejects(async()=>m.route.handler(c));assert.equal(calls,0);
  enabled=true;await assert.rejects(async()=>m.route.handler(c));assert.equal(calls,1);
});
