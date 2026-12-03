import assert from 'node:assert/strict';
import test from 'node:test';
import {Router,type AuthUser,type AuthedCtx} from '../src/http/router.ts';
import {TECHBASE_CATALOG} from '../src/domain/techbase.ts';
import {parseTechDocumentSearch,TechDocumentSearchService} from '../src/services/techDocumentSearchService.ts';
import {registerTechDocumentSearchRoutes} from '../src/http/techDocumentSearchRoutes.ts';
import {sha256} from '../src/util.ts';

const id='00000000-0000-4000-8000-000000000001',token='a'.repeat(43);
const user:AuthUser={id,phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const actor={userId:id,sessionId:sha256(token)};
const car={category:'truck' as const,brandKey:'renault',modelKey:'premium',year:2010};
const source=TECHBASE_CATALOG.find(d=>d.id==='renault-premium-book')!;
const command={audience:'driver',vehicle:car};
function fixture(){
  let allowed=true,authorized=true,changed=false,resolves=0,reads=0,policies=0;
  let docs=[source];
  const service=new TechDocumentSearchService({async validateSelection(u,context,s,opts){
    assert.equal(u.id,id);assert.equal(context,'client');assert.deepEqual(s,car);
    assert.deepEqual(opts,{includeHeavy:true,workflow:'repair'});resolves++;
    return {brand:{category:'truck',key:'renault',name:'Renault',aliases:[],sourceKey:'catalog-a'},
      model:{category:'truck',brandKey:'renault',key:'premium',name:changed&&resolves>1?'Other':'Premium',
        aliases:[],yearFrom:2000,yearTo:2013,sourceKey:'catalog-a'},
      verifiedCatalogReference:true,vinDecoded:false,partsFitmentVerified:false};
  }},{async list(a,audience){reads++;assert.deepEqual(a,actor);assert.equal(audience,'driver');
    return authorized?{audiences:['driver'],documents:docs}:null;
  }},{async authorize(){policies++;return allowed;}});
  return {service,counts:()=>[resolves,reads,policies],allow:(v:boolean)=>{allowed=v;},rights:(v:boolean)=>{authorized=v;},
    change:()=>{changed=true;},docs:(v:typeof docs)=>{docs=v;}};
}
test('strict command refuses free-form vehicle names, VIN, ECU serial and unknown parameters',()=>{
  assert.deepEqual(parseTechDocumentSearch(command).vehicle,car);
  for(const raw of [{...command,vin:'example'},{...command,ecuSerial:'123'},
    {...command,vehicle:{...car,make:'Renault'}},{audience:'driver'},
    {...command,vehicle:{...car,modelKey:'../other'}},{...command,page:1001}])
    assert.throws(()=>parseTechDocumentSearch(raw));
});
test('canonical vehicle selection and revision gate constrain results, never confirm fitment',async()=>{
  const f=fixture();const r=await f.service.search(actor,user,command);
  assert.equal(r.vehicleReference,'catalog_names_only');assert.equal(r.rights,'current_link_gate');
  assert.equal(r.total,1);assert.equal(r.records[0].id,source.id);
  assert.equal(r.records[0].vinCompatibility,'unknown');assert.equal(r.records[0].ecuCompatibility,'unknown');
  assert.deepEqual(f.counts(),[2,1,2]);
});
test('denied or unavailable revision gate never falls back to original catalog',async()=>{
  const f=fixture();f.rights(false);
  await assert.rejects(f.service.search(actor,user,command));
  const g=fixture();g.docs([]);
  const r=await g.service.search(actor,user,command);
  assert.equal(r.total,0);assert.deepEqual(r.records,[]);assert.equal(r.hasMore,false);
});
test('tampered source digest or duplicate permitted identity fails closed',async()=>{
  const f=fixture();f.docs([{...source,url:'https://example.com/'}]);
  await assert.rejects(f.service.search(actor,user,command));
  const g=fixture();g.docs([source,source]);await assert.rejects(g.service.search(actor,user,command));
});
test('canonical selection change during search denies response',async()=>{
  const f=fixture();f.change();await assert.rejects(f.service.search(actor,user,command));
});
test('actor and role checks, including independent current policy, precede catalog reads',async()=>{
  const f=fixture();f.allow(false);
  await assert.rejects(f.service.search(actor,user,command));assert.deepEqual(f.counts(),[0,0,1]);
  const g=fixture();await assert.rejects(g.service.search(actor,user,{...command,audience:'master'}));
  await assert.rejects(g.service.search({...actor,userId:'other'},user,command));assert.deepEqual(g.counts(),[0,0,0]);
});
test('route denies disabled gate, missing bearer, excess body and exhausted budget',async()=>{
  const r=new Router();let enabled=false,admit=true,calls=0;
  registerTechDocumentSearchRoutes(r,{async authenticate(){return user;}},{async search(){calls++;throw Error('must not call search');}},
    {enabled:()=>enabled,async admit(){return admit;}});
  const match=r.match('POST','/api/techbase/documents/search')!;
  const ctx={params:{},query:new URLSearchParams(),headers:{authorization:'Bearer '+token,'content-type':'application/json'},
    user,body:command,rawBody:JSON.stringify(command)} as AuthedCtx;
  await assert.rejects(async()=>match.route.handler(ctx));enabled=true;
  await assert.rejects(async()=>match.route.handler({...ctx,headers:{}}));
  await assert.rejects(async()=>match.route.handler({...ctx,rawBody:'x'.repeat(4097)}));
  admit=false;await assert.rejects(async()=>match.route.handler(ctx));assert.equal(calls,0);
});
