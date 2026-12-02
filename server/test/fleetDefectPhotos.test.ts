import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {forbidden,type AuthUser} from '../src/http/router.ts';
import {FleetDefectPhotos,type DefectPhotoAuthorization} from '../src/services/fleetDefectPhotos.ts';
const uuid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:uuid(1),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const scope={organizationId:uuid(2),vehicleId:uuid(3),defectId:uuid(4)};
const secret='test-only-secret-012345678901234567890123456789';
const body=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(1024,23)]);
const data='data:image/png;base64,'+body.toString('base64');
const code=(c:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===c;
function fixture(){
  let allowed=true,write=true,count:number|undefined,rows:any[]=[];
  const q={
    async one(sql:string,p:unknown[]){
      assert.deepEqual(p.slice(0,3),[scope.organizationId,scope.vehicleId,scope.defectId]);
      if(sql.includes('from fleet_defects '))return {defect_id:scope.defectId};
      if(sql.includes('count(*)'))return {n:count??rows.length};
      if(sql.includes('insert into fleet_defect_photos')){
        const [,,,id,uploader_id,purpose,mime,size_bytes,sha256,iv,tag,ciphertext]=p;
        const row={id,uploader_id,purpose,mime,size_bytes,sha256,iv,tag,ciphertext,created_at:new Date(0)};
        rows.push(row);return row;
      }
      if(sql.includes('uploader_id=$4'))return rows.find(r=>r.uploader_id===p[3]&&r.purpose===p[4]&&r.sha256===p[5])??null;
      return rows.find(r=>r.id===p[3])??null;
    },
    async query(){return rows;},
  } as unknown as Queryable;
  const db={tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  const acl:DefectPhotoAuthorization={
    async read(tx,a,s){assert.equal(tx,q);assert.equal(a.id,actor.id);assert.deepEqual(s,scope);if(!allowed)throw forbidden();},
    async upload(tx){assert.equal(tx,q);if(!write)throw forbidden();},
  };
  return {db,service:new FleetDefectPhotos(db,secret,acl),rows,
    revoke:()=>{allowed=false;},denyWrite:()=>{write=false;},limit:()=>{count=24;}};
}
test('encrypted bytes roundtrip; retry returns same ID and public metadata omits ciphertext',async()=>{
  const f=fixture(),first=await f.service.upload(actor,scope,'inspection',data);
  assert.equal(first.replayed,false);
  assert.equal((await f.service.upload(actor,scope,'inspection',data)).id,first.id);
  assert.equal(f.rows.length,1);
  assert.notEqual(f.rows[0].ciphertext,'\\x'+body.toString('hex'));
  assert.deepEqual((await f.service.file(actor,scope,first.id)).body,body);
  const list=await f.service.list(actor,scope);
  assert.equal(list.length,1);assert.equal('ciphertext' in list[0],false);
});
test('revoked rights deny list, read and duplicate upload; write is separate',async()=>{
  const f=fixture(),p=await f.service.upload(actor,scope,'repair',data);
  f.denyWrite();
  await assert.rejects(f.service.upload(actor,scope,'repair',data),code('forbidden'));
  assert.equal((await f.service.list(actor,scope)).length,1);
  f.revoke();
  await assert.rejects(f.service.file(actor,scope,p.id),code('forbidden'));
  await assert.rejects(f.service.list(actor,scope),code('forbidden'));
  await assert.rejects(new FleetDefectPhotos(f.db,secret).list(actor,scope),code('forbidden'));
});
test('tampering with authenticated purpose or ciphertext fails integrity check',async()=>{
  const f=fixture(),p=await f.service.upload(actor,scope,'repair',data);
  f.rows[0].purpose='verification';
  await assert.rejects(f.service.file(actor,scope,p.id),code('photo_integrity_failed'));
  f.rows[0].purpose='repair'; f.rows[0].ciphertext='\\x'+Buffer.alloc(body.length).toString('hex');
  await assert.rejects(f.service.file(actor,scope,p.id),code('photo_integrity_failed'));
});
test('limit permits existing retry but rejects new photo; malformed inputs rejected',async()=>{
  const f=fixture(),p=await f.service.upload(actor,scope,'inspection',data);f.limit();
  assert.equal((await f.service.upload(actor,scope,'inspection',data)).id,p.id);
  await assert.rejects(f.service.upload(actor,scope,'repair',data),code('photos_limit'));
  await assert.rejects(f.service.upload(actor,scope,'repair','data:image/png;base64,abc='),code('bad_image'));
  await assert.rejects(f.service.upload(actor,scope,'other',data),code('invalid_photo_purpose'));
});
