import test from 'node:test';
import assert from 'node:assert/strict';
import {Router, type Ctx} from '../src/http/router.ts';
import {registerMiniSubscriptions} from '../src/services/miniSubscriptions.ts';
import {techBaseIllustratedVersionForRoles} from '../src/domain/techbase.ts';
import type {Db} from '../src/db/index.ts';

const id='maz-dch8167-1-can-reference';
const account='12345678-1234-4234-8234-123456789abc';
const key='a'.repeat(64);

test('Mini exact material pilot uses the web resolver and fails closed',async()=>{
  const flags=['MINI_SUBSCRIPTIONS_ENABLED','MINI_TECHBASE_MATERIAL_PILOT_ENABLED'] as const;
  const before=flags.map(k=>process.env[k]);
  let roles=['master'], expired=false, revoked=false, known=true;
  const q={one:async(sql:string)=>{
    if(sql.includes('select owner_id from mini_subscriptions'))return known?{owner_id:account}:null;
    if(sql.includes('select id from users'))return {id:account};
    if(sql.includes('select * from mini_subscriptions'))return {owner_id:account,account_id:account,
      expires_at:new Date(Date.now()+(expired?-60000:60000)),revoked_at:revoked?new Date():null,key_hash:'x'};
    if(sql.includes('select roles from users'))return {roles};
    throw Error('Unexpected query');
  }};
  const db={tx:async(fn:(v:typeof q)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const r=new Router();registerMiniSubscriptions(r,db);
  const read=async(revision='r1',credential:string|undefined=key,materialId=id)=>{
    const m=r.match('GET','/api/mini/techbase/materials/'+materialId+'/'+revision)!;
    assert.equal(m.route.auth,false); // dedicated subscription credential is checked inside the handler
    return m.route.handler({params:m.params,headers:{'x-mini-subscription-key':credential},query:new URLSearchParams()} as unknown as Ctx);
  };
  const denied=(fn:()=>Promise<unknown>,status=403)=>assert.rejects(fn,{status});
  try{
    process.env.MINI_SUBSCRIPTIONS_ENABLED='true';
    delete process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED;
    await denied(()=>read());
    process.env.MINI_TECHBASE_MATERIAL_PILOT_ENABLED='true';
    process.env.MINI_SUBSCRIPTIONS_ENABLED='false';
    await denied(()=>read());
    process.env.MINI_SUBSCRIPTIONS_ENABLED='true';
    await denied(()=>read('r1','invalid'));
    known=false;await denied(()=>read());known=true;
    expired=true;await denied(()=>read());expired=false;
    revoked=true;await denied(()=>read());revoked=false;
    for(const role of ['client','driver','tow','insurer']){
      roles=[role];await denied(()=>read());
    }
    for(const role of ['master','service','admin','moderator']){
      roles=[role];
      const result=await read();
      assert.deepEqual(result,{accountId:account,material:techBaseIllustratedVersionForRoles(roles,'master',id,'r1')});
      assert.ok(result.material);
      await denied(()=>read('r2'),404);
      await denied(()=>read('r1',key,'other-component'),404);
    }
    assert.equal(r.match('POST','/api/mini/techbase/materials/'+id+'/r1'),null);
  }finally{
    flags.forEach((k,i)=>{if(before[i]===undefined)delete process.env[k];else process.env[k]=before[i];});
  }
});
