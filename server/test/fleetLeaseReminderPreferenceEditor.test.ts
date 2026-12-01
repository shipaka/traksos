import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetLeaseReminderPreferenceEditor as Editor,type PreferenceGrant} from '../../web/src/screens/fleetLeaseReminderPreferenceEditor.ts';

const grant:PreferenceGrant={capability:'fleet_lease_reminder_owner',actorId:'10000000-0000-4000-8000-000000000001',
  sessionEpoch:'session-a',scopeEpoch:'scope-a',generation:1,canEdit:true};
const rev='10000000-0000-4000-8000-000000000002',intent='x'.repeat(48);
const off={value:{revision:null,enabled:false,leadDays:[]},intent};
function fixture(){
  const editor=new Editor(),t=editor.beginRead(grant,true)!;
  assert.equal(editor.acceptRead(t,grant,true,off,100),true);
  return {editor,view:()=>editor.view(grant,101,true)};
}
function attempt(editor:Editor){
  assert.equal(editor.edit(grant,101,true,{enabled:true,leadDays:[30,7]}),true);
  const a=editor.beginSave(grant,102,true,true);
  assert.ok(a);return a;
}
test('initial off is not opt-in; explicit offsets and confirmation required',()=>{
  const {editor,view}=fixture();
  const v=view();assert.equal(v.status,'ready');if(v.status!=='ready')throw Error('not ready');
  assert.equal(v.canSave,false);
  editor.edit(grant,101,true,{enabled:true,leadDays:[]});
  assert.equal(editor.beginSave(grant,102,true,true),null);
  editor.edit(grant,101,true,{enabled:true,leadDays:[7]});
  assert.equal(editor.beginSave(grant,102,true,false),null);
});
test('single exact normalized command; fresh read required even after saved ACK',()=>{
  const {editor,view}=fixture(),a=attempt(editor);
  assert.deepEqual(a.body,{intent,expectedRevision:null,enabled:true,leadDays:[7,30]});
  assert.equal(editor.beginSave(grant,103,true,true),null);
  assert.equal(editor.beginRead(grant,true),null);
  assert.equal(editor.finishSave(a.ticket,grant,true,{status:'saved',value:{revision:rev,enabled:true,leadDays:[7,30]}}),true);
  assert.deepEqual(view(),{status:'refresh_required',notice:'saved'});
  assert.equal(editor.beginSave(grant,104,true,true),null);
  const t=editor.beginRead(grant,true)!;
  assert.equal(editor.acceptRead(t,grant,true,{value:{revision:rev,enabled:true,leadDays:[7,30]},intent},105),true);
});
test('ambiguous and mismatched ACK never prove success or allow automatic replay',()=>{
  for(const ack of [null,{status:'saved',value:{revision:rev,enabled:true,leadDays:[7]}},
    {status:'saved',value:{revision:null,enabled:false,leadDays:[]}}]){
    const {editor,view}=fixture(),a=attempt(editor);
    assert.equal(editor.finishSave(a.ticket,grant,true,ack),false);
    assert.deepEqual(view(),{status:'refresh_required',notice:'unconfirmed'});
    assert.equal(editor.beginSave(grant,103,true,true),null);
  }
});
test('conflict requires refresh and a new explicit decision',()=>{
  const {editor,view}=fixture(),a=attempt(editor);
  assert.equal(editor.finishSave(a.ticket,grant,true,{status:'conflict',value:{revision:rev,enabled:false,leadDays:[]}}),true);
  assert.deepEqual(view(),{status:'refresh_required',notice:'conflict'});
  assert.equal(editor.edit(grant,103,true,{enabled:true,leadDays:[7]}),false);
});
test('parent scope and generation changes or invalidation discard late results',()=>{
  const editor=new Editor(),old=editor.beginRead(grant,true)!;
  const next={...grant,scopeEpoch:'scope-b',generation:2};
  const fresh=editor.beginRead(next,true)!;
  assert.equal(editor.acceptRead(old,next,true,off,100),false);
  assert.equal(editor.acceptRead(fresh,next,true,off,100),true);
  assert.equal(editor.view(grant,101,true).status,'hidden');
  editor.invalidate();assert.equal(editor.view(next,101,true).status,'hidden');
});
test('expiry, background and read-only capability deny edits',()=>{
  const {editor}=fixture();
  assert.equal(editor.view(grant,30100,true).status,'refresh_required');
  assert.equal(editor.beginSave(grant,30100,true,true),null);
  assert.equal(editor.view(grant,101,false).status,'hidden');
  const readOnly={...grant,canEdit:false};
  const t=editor.beginRead(readOnly,true)!;
  assert.equal(editor.acceptRead(t,readOnly,true,off,100),true);
  assert.equal(editor.edit(readOnly,101,true,{enabled:true,leadDays:[7]}),false);
});
test('malformed DTO and extra private fields cannot populate editor',()=>{
  for(const bad of [{...off,organizationId:'secret'},
    {...off,value:{revision:null,enabled:true,leadDays:[7]}},
    {...off,value:{revision:rev,enabled:true,leadDays:[7,7]}},
    {...off,intent:'short'}]){
    const editor=new Editor(),t=editor.beginRead(grant,true)!;
    assert.equal(editor.acceptRead(t,grant,true,bad,100),false);
    assert.equal(editor.view(grant,101,true).status,'unavailable');
  }
});
