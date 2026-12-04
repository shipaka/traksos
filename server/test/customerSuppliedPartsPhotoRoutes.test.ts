import assert from 'node:assert/strict';
import test from 'node:test';
import {Router,Raw,type AuthedCtx,type AuthUser} from '../src/http/router.ts';
import {decodeCustomerPartsUpload,registerCustomerPartsPhotoRoutes} from '../src/http/customerSuppliedPartsPhotoRoutes.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const bytes=Buffer.alloc(1024,5);bytes.set([255,216,255],0);
const body={scopeEpoch:id(1),requestId:id(2),jpegBase64:bytes.toString('base64')};
const token='a'.repeat(43),orderId=id(3),photoId=id(4);
const user:AuthUser={id:id(5),name:null,phone:'',roles:['client'],status:'active',owner_id:null};
const base='/api/orders/'+orderId+'/customer-parts/photos';

test('strict upload envelope rejects noncanonical base64 and excess input',()=>{
  assert.deepEqual(decodeCustomerPartsUpload(body).bytes,bytes);
  for(const value of [{...body,extra:true},{...body,scopeEpoch:'wrong'},
    {...body,jpegBase64:body.jpegBase64+'\n'},{...body,jpegBase64:Buffer.alloc(700001).toString('base64')},
    {...body,jpegBase64:Buffer.alloc(1024).toString('base64')}])assert.throws(()=>decodeCustomerPartsUpload(value));
});
function fixture(){
  const router=new Router();let enabled=true,admit=true,live:AuthUser|null=user,role=user.roles;
  let authCalls=0,revokeAfter=Infinity,uploads=0,reads=0;
  registerCustomerPartsPhotoRoutes(router,{async authenticate(){return ++authCalls>=revokeAfter?null:live;}},{
    async upload(){uploads++;return {id:photoId,duplicate:false};},
    async file(){reads++;return {mime:'image/jpeg',body:bytes};}
  },{enabled:()=>enabled,async admit(){return admit;}});
  async function call(method:string,patch:Partial<AuthedCtx>={}){
    const path=method==='POST'?base:base+'/'+id(1)+'/'+photoId;
    const match=router.match(method,path)!;
    return match.route.handler({params:match.params,user:{...user,roles:role},headers:{authorization:'Bearer '+token},
      query:new URLSearchParams(),rawBody:JSON.stringify(body),body,...patch} as AuthedCtx);
  }
  return {call,counts:()=>[uploads,reads],disable:()=>{enabled=false;},deny:()=>{admit=false;},
    master:()=>{role=['master'];live={...user,roles:role};},revoke:()=>{revokeAfter=authCalls+2;}};
}
test('disabled gate or missing admission never reaches photo service',async()=>{
  const f=fixture();f.disable();await assert.rejects(f.call('POST'));assert.deepEqual(f.counts(),[0,0]);
  const g=fixture();g.deny();await assert.rejects(g.call('GET'));assert.deepEqual(g.counts(),[0,0]);
});
test('bearer, actor mismatch, query and body cap denied',async()=>{
  const f=fixture();
  await assert.rejects(f.call('GET',{headers:{authorization:'Bearer '+token+' '}}));
  await assert.rejects(f.call('GET',{user:{...user,id:id(9)}}));
  await assert.rejects(f.call('GET',{query:new URLSearchParams('token=x')}));
  await assert.rejects(f.call('POST',{rawBody:'x'.repeat(950001)}));
  assert.deepEqual(f.counts(),[0,0]);
});
test('master cannot upload; authorized private read has no-store headers',async()=>{
  const f=fixture();f.master();await assert.rejects(f.call('POST'));
  const r=await f.call('GET');assert.ok(r instanceof Raw);assert.equal(r.mime,'image/jpeg');
  assert.equal(r.headers['cache-control'],'private, no-store');assert.deepEqual(f.counts(),[0,1]);
});
test('post-operation session revocation withholds file or receipt',async()=>{
  const f=fixture();f.revoke();await assert.rejects(f.call('GET'));assert.deepEqual(f.counts(),[0,1]);
  const g=fixture();g.revoke();await assert.rejects(g.call('POST'));assert.deepEqual(g.counts(),[1,0]);
});
test('successful upload returns only scoped receipt',async()=>{
  const f=fixture();assert.deepEqual(await f.call('POST'),{id:photoId,duplicate:false});assert.deepEqual(f.counts(),[1,0]);
});
