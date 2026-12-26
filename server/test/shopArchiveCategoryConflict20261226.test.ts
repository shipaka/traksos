import test from 'node:test';
import assert from 'node:assert/strict';
import {archivePage,reviewArchive} from '../src/services/shopArchive.ts';
import type {Db} from '../src/db/index.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';

const user:AuthUser={id:'fixture',phone:'',name:null,roles:['admin'],status:'active',owner_id:null};
const v={id:'00000000-0000-4000-8000-000000000001',brand:'DAF',model:'CF 75',year:2010,vin:'',engine:'',version:'1'};
const body={action:'preview',vehicleId:v.id,category:'brakes',sheet:['1279502','000001']};
const categories={brakes:'Тормоза',suspension:'Подвеска'};
function fixture(){
  let calls=0;
  const db={tx:async(fn:any)=>{calls++;return fn({one:async(sql:string)=>{assert.match(sql,/select id,brand,model/);return v;},query:async(sql:string)=>{assert.match(sql,/^select article,name,evidence/);return [];}});}} as unknown as Db;
  return {db,calls:()=>calls};
}
test('admin scoped preview reports two exact source categories, not a second candidate or fitment',async()=>{
  const f=fixture(),p=await reviewArchive(f.db,user,body,categories) as any;
  assert.equal(f.calls(),1);assert.deepEqual(p.missing,['000001']);
  assert.equal(p.list.length,1);assert.equal(p.list[0].article,'1279502');
  assert.equal(p.list[0].category,'brakes');assert.deepEqual(p.current,[]);
  assert.deepEqual(p.categoryConflicts,[{brand:'DAF',article:'1279502',browseCategories:['brakes'],directoryCategory:'suspension'}]);
  const publicRows=archivePage('all','1279502',0,24).rows;
  const daf=publicRows.filter(r=>r.brand==='DAF'&&r.article==='1279502');
  assert.equal(daf.length,1);assert.equal(daf[0].category,'brakes');
  assert.ok(daf.every(r=>!('categoryConflicts' in r)&&!('directoryCategory' in r)));
  assert.ok(!archivePage('suspension','1279502',0,24).rows.some(r=>r.brand==='DAF'));
  const missing=await reviewArchive(f.db,user,{...body,sheet:['000001']},categories) as any;
  assert.deepEqual(missing.categoryConflicts,[]);
});
test('nonadmin is denied before any archive or database access',async()=>{
  const f=fixture();
  await assert.rejects(reviewArchive(f.db,{...user,roles:['client']},body,categories),(err:unknown)=>err instanceof HttpError&&err.status===403);
  assert.equal(f.calls(),0);
});
