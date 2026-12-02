import test from 'node:test';
import assert from 'node:assert/strict';
import {IncidentBatchAuthConfirmation} from '../../web/src/screens/adminOwnerIncidentBatchAuthConfirmation.ts';
import {IncidentBatchLifecycle} from '../../web/src/screens/adminOwnerIncidentBatchLifecycle.ts';
const id='11111111-1111-1111-1111-111111111111',token='a'.repeat(43),me={id,owner_id:null,roles:['admin']};
function fixture(){
 let seq=0,invalidated=0,live=token;
 const auth=new IncidentBatchAuthConfirmation({token:()=>live,visible:()=>true,online:()=>true,generation:()=>String(++seq)});
 const life=new IncidentBatchLifecycle({token:()=>live,visible:()=>true,online:()=>true,generation:()=>String(++seq),
   invalidate:()=>{invalidated++;},authCurrent:a=>{const p=auth.snapshot();return !!p&&p.actorId===a.actorId&&p.token===a.token&&p.confirmation===a.confirmation;}});
 auth.subscribe(()=>life.authProofChanged());
 function observe(){const p=auth.snapshot();if(p)life.observe({...p,roles:['admin'],ownerId:null,mode:'admin'});}
 return {auth,life,observe,invalidated:()=>invalidated,token:(s:string)=>{live=s;}};
}
test('starting canonical reload retires old scope synchronously before React render',()=>{const f=fixture();f.auth.accept(f.auth.begin(token),me);f.observe();const old=f.life.snapshot()!;assert.ok(old);const t=f.auth.begin(token);assert.equal(f.life.isCurrent(old),false);assert.equal(f.invalidated(),1);assert.equal(f.auth.accept(t,me),true);f.observe();assert.notDeepEqual(f.life.snapshot(),old);});
test('new proof never resurrects old observation without parent acceptance',()=>{const f=fixture();f.auth.accept(f.auth.begin(token),me);f.observe();const old=f.life.snapshot()!;f.auth.accept(f.auth.begin(token),me);assert.equal(f.life.snapshot(),null);assert.equal(f.life.isCurrent(old),false);f.observe();assert.ok(f.life.snapshot());});
test('auth failure and logout keep local scope closed even for same token',()=>{const f=fixture();f.auth.accept(f.auth.begin(token),me);f.observe();const old=f.life.snapshot()!;const t=f.auth.begin(token);f.auth.fail(t);f.auth.invalidate();assert.equal(f.life.isCurrent(old),false);assert.equal(f.life.snapshot(),null);});
test('token mismatch denies both proof and lifecycle before an event arrives',()=>{const f=fixture();f.auth.accept(f.auth.begin(token),me);f.observe();const old=f.life.snapshot()!;f.token('b'.repeat(43));assert.equal(f.auth.snapshot(),null);assert.equal(f.life.isCurrent(old),false);});
