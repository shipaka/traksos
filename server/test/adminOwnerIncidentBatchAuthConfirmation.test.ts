import test from 'node:test';
import assert from 'node:assert/strict';
import {IncidentBatchAuthConfirmation} from '../../web/src/screens/adminOwnerIncidentBatchAuthConfirmation.ts';
const id='11111111-1111-1111-1111-111111111111',token='a'.repeat(43),me={id,owner_id:null,roles:['admin']};
function fixture(){
 let live:string|null=token,visible=true,online=true,seq=0,repeat=false;
 const c=new IncidentBatchAuthConfirmation({token:()=>live,visible:()=>visible,online:()=>online,generation:()=>repeat?'s1':'s'+(++seq)});
 return {c,token:(t:string|null)=>{live=t;},hide:()=>{visible=false;},offline:()=>{online=false;},repeat:()=>{repeat=true;}};
}
test('only latest accepted canonical response creates confirmation',()=>{const {c}=fixture();const first=c.begin(token),second=c.begin(token);assert.equal(c.accept(first,me),false);assert.equal(c.accept(second,me),true);assert.deepEqual(c.snapshot(),{actorId:id,token,confirmation:'s1'});assert.equal(c.accept(second,me),false);});
test('forged or copied ticket is not a request',()=>{const {c}=fixture();const t=c.begin(token)!;assert.equal(c.accept({...t},me),false);assert.equal(c.accept(t,me),true);});
test('auth event, same-token logout/login and mode invalidation retire in-flight proof',()=>{const f=fixture();const t=f.c.begin(token);f.c.invalidate();assert.equal(f.c.accept(t,me),false);assert.equal(f.c.accept(f.c.begin(token),me),true);const old=f.c.snapshot();f.c.invalidate();assert.equal(f.c.snapshot(),null);assert.equal(f.c.accept(f.c.begin(token),me),true);assert.notDeepEqual(f.c.snapshot(),old);});
test('offline profile and mixed roles cannot grant confirmation',()=>{for(const raw of [null,{...me,roles:['client','admin']},{...me,owner_id:id},{...me,roles:['moderator']},{...me,id:'bad'}]){const {c}=fixture();assert.equal(c.accept(c.begin(token),raw),false);assert.equal(c.snapshot(),null);}const f=fixture();const t=f.c.begin(token);f.offline();assert.equal(f.c.accept(t,me),false);});
test('old failure cannot erase newer accepted response',()=>{const {c}=fixture();const a=c.begin(token),b=c.begin(token);assert.equal(c.accept(b,me),true);c.fail(a);assert.ok(c.snapshot());});
test('live token and foreground checked before any snapshot or acceptance',()=>{const f=fixture();const t=f.c.begin(token);f.token('b'.repeat(43));assert.equal(f.c.accept(t,me),false);assert.equal(f.c.begin(token),null);f.token(token);assert.equal(f.c.accept(f.c.begin(token),me),true);f.hide();assert.equal(f.c.snapshot(),null);});
test('generation collision and disposed observer fail closed',()=>{const f=fixture();assert.equal(f.c.accept(f.c.begin(token),me),true);f.repeat();assert.equal(f.c.accept(f.c.begin(token),me),false);assert.equal(f.c.begin(token),null);const g=fixture();g.c.dispose();assert.equal(g.c.begin(token),null);});
