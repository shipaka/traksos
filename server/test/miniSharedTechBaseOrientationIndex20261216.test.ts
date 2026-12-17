import test from 'node:test';
import assert from 'node:assert/strict';
import {listMiniSharedOrientations} from '../src/domain/miniSharedTechBaseOrientations.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {registerMiniSubscriptions} from '../src/services/miniSubscriptions.ts';
import type {Db} from '../src/db/index.ts';

test('approved no-code index lists exact variant r1 only when the server SVG exists',
 {skip:process.env.QA_REQUIRE_MINI_FIGURES!=='1'},async()=>{
 for(const [make,model,count] of [['Iveco','Eurocargo Euro VI',8],['IVECO','Stralis  Euro VI',8],['Renault','T',16],['Renault','T High',16],['Volvo','Volvo FH4',81],['Volvo','FH (4)',81],['Volvo','FH4',23],['Ford Trucks','F-MAX',22],['Ford Trucks','F-LINE',44],['МАЗ','5440С5',22],['МАЗ','5440С9',22],['МАЗ','5440С5-8520-000',12]] as const){
  const found=await listMiniSharedOrientations(['master'],{make,model});
  assert.equal(found.length,count);
  assert.ok(found.length<=96,'would exceed the Android orientation list cap');
  if(make==='Volvo'&&count===81)assert.equal(new Set(found.map(row=>row.system)).size,13);
  assert.equal(new Set(found.map(row=>row.id)).size,count);
  if(model==='F-LINE')assert.equal(new Set(found.map(row=>row.system)).size,2);
  for(const row of found){
   assert.equal(row.version,'r1');
   assert.deepEqual(Object.keys(row).sort(),['id','system','title','version']);
   assert.ok(row.title&&row.system);
  }
  assert.deepEqual(await listMiniSharedOrientations(['driver'],{make,model}),[]);
 }
 for(const [make,model] of [['Iveco','Stralis Euro V'],['Iveco','Eurocargo'],['Renault','Premium'],['Volvo','T High'],['Volvo','FH3'],['Ford Trucks','F-LINE 9L'],['Ford Trucks','F-MAX MCA'],['МАЗ','5440В9'],['МАЗ','5440С5-9999-000']]){
  assert.deepEqual(await listMiniSharedOrientations(['master'],{make,model}),[]);
 }
});

test('server orientation route retains the same credential, flags and read-only shape',async()=>{
 const flags=['MINI_SUBSCRIPTIONS_ENABLED','MINI_TECHBASE_MATERIAL_PILOT_ENABLED','MINI_TECHBASE_SHARED_ENABLED'] as const;
 const initial=flags.map(flag=>process.env[flag]);flags.forEach(flag=>process.env[flag]='true');
 const account='12345678-1234-4234-8234-123456789abc',key='c'.repeat(64);
 let roles=['master'],revoked=false;
 const q={one:async(sql:string)=>{
  if(sql.includes('select owner_id from mini_subscriptions'))return{owner_id:account};
  if(sql.includes('select id from users'))return{id:account};
  if(sql.includes('select * from mini_subscriptions'))return{owner_id:account,account_id:account,key_hash:'fixture',expires_at:new Date(Date.now()+60000),revoked_at:revoked?new Date():null};
  if(sql.includes('select roles from users'))return {roles};
  throw new Error('unexpected query');
 }};
 const db={tx:async(fn:(v:typeof q)=>Promise<unknown>)=>fn(q)} as unknown as Db;
 const r=new Router();registerMiniSubscriptions(r,db);
 const path='/api/mini/techbase/orientations';
 const m=r.match('GET',path)!;
 const read=async(query='make=Renault&model=Premium',credential=key)=>
  m.route.handler({params:m.params,headers:{'x-mini-subscription-key':credential},query:new URLSearchParams(query)} as unknown as Ctx);
 try{
  assert.equal(r.match('POST',path),null);
  assert.deepEqual(await read(),{accountId:account,make:'Renault',model:'Premium',items:[]});
  await assert.rejects(read('make=Renault&make=Iveco&model=T'),{status:400});
  await assert.rejects(read('make=Renault&model=T&code=1234'),{status:400});
  await assert.rejects(read('make=Renault'),{status:400});
  await assert.rejects(read(undefined,'incorrect'),{status:403});
  roles=['driver'];await assert.rejects(read(),{status:403});roles=['master'];
  revoked=true;await assert.rejects(read(),{status:403});revoked=false;
  delete process.env[flags[2]];await assert.rejects(read(),{status:404});
 }finally{flags.forEach((f,i)=>{if(initial[i]===undefined)delete process.env[f];else process.env[f]=initial[i];});}
});
