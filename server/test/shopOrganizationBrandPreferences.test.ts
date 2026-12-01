import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,HttpError,type AuthUser} from '../src/http/router.ts';
import {ShopOrganizationBrandPreferences,validateOrgBrandGrant,orgBrandChangeInput,orgBrandBrowseInput,type OrgBrandAuthority} from '../src/services/shopOrganizationBrandPreferences.ts';
import {registerShopOrganizationBrandPreferenceRoutes,ORG_BRAND_READ,ORG_BRAND_BROWSE} from '../src/http/shopOrganizationBrandPreferenceRoutes.ts';

const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'fixture',name:null,roles:['client'],status:'active',owner_id:null};
const scope={organizationId:id(2),membershipId:id(3),legalEpoch:'verified-period-1',authorityRevision:'grant-1'};
const read={organizationId:scope.organizationId,category:'brakes'};
const cmd={scope,category:'brakes',expectedVersion:0,requestId:id(4),brands:['A']};
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
function fixture(){
  let member=true,epoch='verified-period-1',rev='grant-1',allowEdit=true;
  const rows:{org:string;epoch:string;category:string;revision:number;request:string;actor_id:string;membership_id:string;authority_revision:string;brands:string[]}[]=[];
  const one=async(sql:string,p:unknown[]=[])=>{
    if(sql.includes('from fleet_organizations'))return {id:p[0]};
    if(sql.includes('from users u join sessions'))return {id:actor.id};
    if(sql.includes('from fleet_organization_memberships'))return member?{id:scope.membershipId,member_role:'mechanic'}:null;
    if(sql.includes('from shop_org_brand_preference_revisions')){
      const filtered=rows.filter(r=>r.org===p[0]&&r.epoch===p[1]&&(sql.includes('request_id=$3')?r.request===p[2]:r.category===p[2]));
      return filtered.sort((a,b)=>b.revision-a.revision)[0]??null;
    }
    throw Error('Unexpected one: '+sql);
  };
  const query=async(sql:string,p:unknown[]=[])=>{
    if(sql.includes('select distinct brand'))return [{brand:'A'}];
    if(sql.includes('insert into shop_org_brand_preference_revisions')){
      const [org,epoch,category,revision,request,actor_id,membership_id,authority_revision,brands]=p as [string,string,string,number,string,string,string,string,string[]];
      rows.push({org,epoch,category,revision,request,actor_id,membership_id,authority_revision,brands});return [];
    }
    throw Error('Unexpected query: '+sql);
  };
  const q={one,query} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const authority:OrgBrandAuthority=async(tx,r)=>{
    assert.equal(tx,q);
    if(r.organizationId!==scope.organizationId||r.operation==='browse'||(r.operation==='edit'&&!allowEdit))return null;
    return {organizationId:r.organizationId,actorId:r.actorId,membershipId:r.membershipId,legalEpoch:epoch,
      authorityRevision:rev,operation:r.operation,permitted:true};
  };
  return {db,authority,rows,end:()=>{member=false;},newEpoch:()=>{epoch='verified-period-2';},
    revokeEdit:()=>{allowEdit=false;rev='grant-2';}};
}
test('exact canonical authority rejects other actor, organization, membership or operation',()=>{
  const expected={organizationId:scope.organizationId,actorId:actor.id,membershipId:scope.membershipId,operation:'edit' as const};
  const grant={...scope,actorId:actor.id,operation:'edit',permitted:true};
  assert.deepEqual(validateOrgBrandGrant(grant,expected),scope);
  for(const delta of [{actorId:id(8)},{organizationId:id(8)},{membershipId:id(8)},{operation:'read'},{permitted:false},{extra:true}])
    assert.equal(validateOrgBrandGrant({...grant,...delta},expected),null);
});
test('commands require explicit legal epoch and membership, never arbitrary role or financial authority',()=>{
  assert.ok(orgBrandChangeInput.safeParse(cmd).success);
  assert.equal(orgBrandChangeInput.safeParse({...cmd,scope:{...scope,role:'owner'}}).success,false);
  assert.equal(orgBrandChangeInput.safeParse({...cmd,scope:{...scope,legalEpoch:''}}).success,false);
  assert.equal(orgBrandBrowseInput.safeParse({scope,category:'brakes',preferenceVersion:1,productPage:0,referencePage:0,brands:['A']}).success,false);
});
test('organization revision and replay are isolated by verified legal period',async()=>{
  const f=fixture(),s=new ShopOrganizationBrandPreferences(f.db,f.authority),h='Bearer token';
  assert.deepEqual((await s.read(actor,h,read)).preference,{category:'brakes',version:0,brands:[]});
  const first=await s.change(actor,h,cmd);
  assert.equal(first.applied.version,1);
  assert.deepEqual(await s.change(actor,h,cmd),first);
  await assert.rejects(s.change(actor,h,{...cmd,brands:[]}),status(409));
  await assert.rejects(s.read(actor,h,{...read,organizationId:id(9)}),status(403));
  f.newEpoch();
  assert.equal((await s.read(actor,h,read)).preference.version,0);
  await assert.rejects(s.change(actor,h,cmd),status(409));
  assert.equal(f.rows.length,1);
});
test('technical membership alone cannot edit, and ended membership cannot read',async()=>{
  const f=fixture(),s=new ShopOrganizationBrandPreferences(f.db,f.authority),h='Bearer token';
  f.revokeEdit();
  await assert.rejects(s.change(actor,h,cmd),status(403));
  assert.equal((await s.read(actor,h,read)).preference.version,0);
  f.end();
  await assert.rejects(s.read(actor,h,read),status(403));
  assert.equal(f.rows.length,0);
});
test('registrar requires explicit feature gate and canonical authority',()=>{
  const f=fixture(),r=new Router();
  assert.equal(registerShopOrganizationBrandPreferenceRoutes(r,f.db,{enabled:true,shopEnabled:async()=>true}),false);
  assert.equal(r.match('POST',ORG_BRAND_READ),null);
  assert.equal(registerShopOrganizationBrandPreferenceRoutes(r,f.db,{enabled:true,authority:f.authority,shopEnabled:async()=>true}),true);
  assert.ok(r.match('POST',ORG_BRAND_READ));
  assert.equal(r.match('POST',ORG_BRAND_BROWSE),null);
});
