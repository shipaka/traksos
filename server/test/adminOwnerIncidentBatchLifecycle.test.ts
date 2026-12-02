import test from 'node:test';
import assert from 'node:assert/strict';
import {IncidentBatchLifecycle,type BatchAuthObservation} from '../../web/src/screens/adminOwnerIncidentBatchLifecycle.ts';
const actorId='11111111-1111-1111-1111-111111111111',token='a'.repeat(43);
const a:BatchAuthObservation={actorId,token,confirmation:'confirmed-1',roles:['admin'],ownerId:null,mode:'admin'};
function fixture(){
 let live:string|null=token,visible=true,online=true,seq=0,invalidations=0,duplicate=false;
 const l=new IncidentBatchLifecycle({token:()=>live,visible:()=>visible,online:()=>online,generation:()=>duplicate?'g1':'g'+(++seq),invalidate:()=>{invalidations++;}});
 return {l,invalidations:()=>invalidations,token:(t:string|null)=>{live=t;},hide:()=>{visible=false;l.foregroundLost();},show:()=>{visible=true;l.refresh();},
   offline:()=>{online=false;l.connectionLost();},online:()=>{online=true;l.connectionRestored();},duplicate:()=>{duplicate=true;}};
}
test('only explicit matching owner observation enables local scope',()=>{const f=fixture();assert.equal(f.l.snapshot(),null);f.l.observe({...a,roles:['admin','client']});assert.equal(f.l.snapshot(),null);f.l.observe({...a,ownerId:actorId});assert.equal(f.l.snapshot(),null);f.l.observe(a);assert.ok(f.l.snapshot());});
test('auth event retires confirmation even with same bearer and role',()=>{const f=fixture();f.l.observe(a);const old=f.l.snapshot()!;f.l.retireAuthentication();f.l.observe(a);assert.equal(f.l.snapshot(),null);assert.equal(f.l.isCurrent(old),false);f.l.observe({...a,confirmation:'confirmed-2'});assert.notDeepEqual(f.l.snapshot(),old);});
test('foreground and connection loss retire local generation, not pending history',()=>{const f=fixture();f.l.observe(a);const old=f.l.snapshot()!;f.hide();assert.equal(f.l.isCurrent(old),false);f.show();const next=f.l.snapshot()!;assert.notDeepEqual(old,next);f.offline();assert.equal(f.l.isCurrent(next),false);f.online();assert.notDeepEqual(f.l.snapshot(),next);assert.equal(f.invalidations(),2);});
test('mismatched bearer is denied immediately without waiting for React',()=>{const f=fixture();f.l.observe(a);const old=f.l.snapshot()!;f.token('b'.repeat(43));assert.equal(f.l.isCurrent(old),false);f.l.retireAuthentication();f.l.observe({...a,token:'b'.repeat(43)});assert.equal(f.l.snapshot(),null);f.l.observe({...a,token:'b'.repeat(43),confirmation:'confirmed-2'});assert.ok(f.l.snapshot());});
test('mode transition and actor replacement require fresh confirmation',()=>{const f=fixture();f.l.observe(a);const old=f.l.snapshot()!;f.l.observe({...a,mode:'client'});assert.equal(f.l.isCurrent(old),false);f.l.observe(a);assert.equal(f.l.snapshot(),null);f.l.observe({...a,confirmation:'confirmed-2'});assert.ok(f.l.snapshot());});
test('duplicate local generation permanently fails closed',()=>{const f=fixture();f.l.observe(a);f.hide();f.duplicate();f.show();assert.equal(f.l.snapshot(),null);f.l.observe({...a,confirmation:'confirmed-2'});assert.equal(f.l.snapshot(),null);});
test('disposed lifecycle cannot create or restore scope',()=>{const f=fixture();f.l.observe(a);const old=f.l.snapshot()!;f.l.dispose();f.l.observe({...a,confirmation:'confirmed-2'});assert.equal(f.l.isCurrent(old),false);assert.equal(f.l.snapshot(),null);});
