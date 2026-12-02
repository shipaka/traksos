import {test} from 'node:test';
import assert from 'node:assert/strict';
import {StoServiceCatalogSave,catalogSaveMatches,catalogSaveNewerMatches} from '../../web/src/screens/stoServiceCatalogSave.ts';
import {decodeCatalogView,catalogDraft,upsertCatalogDraft,type CatalogOwnerScope} from '../../web/src/screens/stoServiceCatalogEditorModel.ts';

import {catalogDraftChanged,canRefreshCatalogDraft} from '../../web/src/screens/stoServiceCatalogDraftFence.ts';

const scope:CatalogOwnerScope={actorId:'12345678-1234-4234-8234-123456789abc',
  centerId:'22345678-1234-4234-8234-123456789abc',sessionEpoch:'s1',authorityEpoch:'a1'};
const item={id:'32345678-1234-4234-8234-123456789abc',name:'Диагностика',unit:'час',category:'work' as const,
  grossUnitKopecks:12000,tax:{kind:'included' as const,unitTaxKopecks:2000},active:true};
const view=decodeCatalogView({centerId:scope.centerId,kind:'catalog',revision:'1',fingerprint:'a'.repeat(64),
  items:[{...item,revision:'1'}]},scope,100);
const draft=()=>upsertCatalogDraft(catalogDraft(view),{...item,grossUnitKopecks:15000});
const requestKey='catalog-request-001';
const ack={centerId:scope.centerId,revision:'2',requestKey,fingerprint:'b'.repeat(64)};
const current=()=>decodeCatalogView({centerId:scope.centerId,kind:'catalog',revision:'2',fingerprint:ack.fingerprint,
  items:[{...item,grossUnitKopecks:15000,revision:'2'}]},scope,200);
const begin=(c:StoServiceCatalogSave)=>c.begin(scope,view,101,draft(),requestKey,true);

test('one pending save with exact immutable body and nested tax',()=>{
  const c=new StoServiceCatalogSave(),p=begin(c);
  assert.equal(p.body.expectedVersion,1);assert.equal(p.body.requestKey,requestKey);
  assert.ok(Object.isFrozen(p.body)&&Object.isFrozen(p.body.items)&&Object.isFrozen(p.body.items[0].tax));
  assert.throws(()=>begin(c));
});
test('stale or unconfirmed draft cannot begin',()=>{
  const c=new StoServiceCatalogSave();
  assert.throws(()=>c.begin(scope,view,30100,draft(),requestKey,true));
  assert.throws(()=>c.begin(scope,view,101,draft(),requestKey,false));
  assert.equal(c.snapshot(),null);
});
test('exact explicit retry only within same owner and epochs',()=>{
  const c=new StoServiceCatalogSave(),p=begin(c);
  c.uncertain(p.attempt);
  assert.throws(()=>c.retry(scope,false));
  assert.throws(()=>c.retry({...scope,sessionEpoch:'s2'},true));
  const next=c.retry(scope,true);assert.equal(next.body,p.body);
  assert.notEqual(next.attempt,p.attempt);
  assert.equal(c.settle(p.attempt,ack,150),false);
  c.uncertain(p.attempt);assert.equal(c.snapshot()?.phase,'sending');
});
test('wrong request, scope, revision or fingerprint cannot confirm save',()=>{
  for(const a of [{...ack,requestKey:'other'},{...ack,centerId:scope.actorId},{...ack,revision:'3'},
    {...ack,fingerprint:'invalid'},null]){
    const c=new StoServiceCatalogSave(),p=begin(c);
    assert.equal(c.settle(p.attempt,a,150),false);assert.equal(c.snapshot()?.phase,'uncertain');
  }
});
test('confirmed save needs exact later fresh catalog including all item content',()=>{
  const c=new StoServiceCatalogSave(),p=begin(c);
  assert.equal(c.settle(p.attempt,ack,150),true);
  const v=current();
  assert.equal(c.reconcile(scope,{...v,receivedAt:149},201),false);
  assert.equal(c.reconcile(scope,{...v,version:3},201),false);
  assert.equal(c.reconcile(scope,{...v,items:[]},201),false);
  assert.equal(c.reconcile(scope,{...v,items:[{...v.items[0],grossUnitKopecks:16000}]},201),false);
  assert.equal(c.reconcile(scope,v,30200),false);
  assert.equal(c.reconcile(scope,v,201),true);assert.equal(c.snapshot(),null);
});
test('unknown outcome not cleared by matching GET alone or changed scope',()=>{
  const c=new StoServiceCatalogSave(),p=begin(c);c.uncertain(p.attempt);
  assert.equal(c.reconcile(scope,current(),201),false);
  const next=c.retry(scope,true);c.settle(next.attempt,ack,150);
  assert.equal(catalogSaveMatches(c.snapshot()!,{...scope,authorityEpoch:'a2'},current(),201),false);
});
test('subscription reflects save transitions',()=>{
  const c=new StoServiceCatalogSave();let count=0;
  const off=c.subscribe(()=>count++);const p=begin(c);c.uncertain(p.attempt);
  off();c.retry(scope,true);assert.equal(count,2);
});

test('catalog draft freshness expiry does not change content or authorize a save',()=>{
  const edited=draft();assert.ok(catalogDraftChanged(view,edited));
  assert.equal(catalogDraftChanged(view,catalogDraft(view)),false);
  assert.throws(()=>new StoServiceCatalogSave().begin(scope,view,30100,edited,requestKey,true));
  assert.equal(edited[0].grossUnitKopecks,15000);
});
test('fresh exact same revision allows preserving draft and a new explicit save',()=>{
  const refreshed={...view,receivedAt:40000},edited=draft();
  assert.ok(canRefreshCatalogDraft(scope,view,refreshed,40001));
  assert.throws(()=>new StoServiceCatalogSave().begin(scope,refreshed,40001,edited,requestKey,false));
  assert.equal(new StoServiceCatalogSave().begin(scope,refreshed,40001,edited,requestKey,true).body.items[0].grossUnitKopecks,15000);
});
test('refresh refuses changed revision, digest or item revision/content',()=>{
  const refreshed={...view,receivedAt:40000};
  for(const other of [{...refreshed,version:2},{...refreshed,fingerprint:'c'.repeat(64)},
    {...refreshed,items:[]},{...refreshed,items:[{...view.items[0],name:'Other'}]}]){
    assert.equal(canRefreshCatalogDraft(scope,view,other,40001),false);
  }
});
test('refresh refuses old time and changed session, authority or station',()=>{
  const refreshed={...view,receivedAt:40000};
  assert.equal(canRefreshCatalogDraft(scope,view,refreshed,70000),false);
  assert.equal(canRefreshCatalogDraft(scope,view,{...refreshed,receivedAt:99},100),false);
  for(const other of [{...scope,sessionEpoch:'s2'},{...scope,authorityEpoch:'a2'},{...scope,centerId:scope.actorId}]){
    assert.equal(canRefreshCatalogDraft(scope,view,{...refreshed,scope:other},40001),false);
  }
});
test('empty version can revalidate but cannot be rebased to a created catalog',()=>{
  const empty=decodeCatalogView({kind:'none',centerId:scope.centerId},scope,100);
  assert.ok(canRefreshCatalogDraft(scope,empty,{...empty,receivedAt:40000},40001));
  assert.equal(canRefreshCatalogDraft(scope,empty,{...view,receivedAt:40000},40001),false);
});

const observed={kind:'observed',...ack};
test('receipt lookup serializes attempts, preserves frozen original body and never retries write',()=>{
  const c=new StoServiceCatalogSave(),p=begin(c);c.uncertain(p.attempt);
  const check=c.beginReceipt(scope);assert.equal(check.phase,'checking');assert.equal(check.body,p.body);
  assert.throws(()=>c.beginReceipt(scope));assert.throws(()=>c.retry(scope,true));
  assert.equal(c.settle(p.attempt,ack,150),false);
  assert.equal(c.settleReceipt(check.attempt,scope,observed,150),'observed');
  assert.equal(c.snapshot()?.confirmation,'receipt');assert.equal(c.reconcile(scope,current(),201),true);
});
test('not observed keeps uncertain and never clears pending even with matching current snapshot',()=>{
  const c=new StoServiceCatalogSave(),p=begin(c);c.uncertain(p.attempt);const check=c.beginReceipt(scope);
  assert.equal(c.settleReceipt(check.attempt,scope,{kind:'not_observed',centerId:scope.centerId},150),'not_observed');
  assert.equal(c.snapshot()?.phase,'uncertain');assert.equal(c.reconcile(scope,current(),201),false);
  assert.equal(c.snapshot()?.body,p.body);
});
test('receipt denies malformed, foreign, extra fields, mismatched key/version/fingerprint',()=>{
  for(const a of [null,[],{...observed,centerId:scope.actorId},{...observed,requestKey:'other'},
    {...observed,revision:'3'},{...observed,fingerprint:'bad'},{...observed,extra:true},
    {kind:'not_observed',centerId:scope.centerId,extra:true}]){
    const c=new StoServiceCatalogSave(),p=begin(c);c.uncertain(p.attempt);const check=c.beginReceipt(scope);
    assert.equal(c.settleReceipt(check.attempt,scope,a,150),'invalid');assert.equal(c.snapshot()?.phase,'uncertain');
  }
});
test('late receipt after cancel or scope change cannot resolve a new attempt',()=>{
  const c=new StoServiceCatalogSave(),p=begin(c);c.uncertain(p.attempt);const old=c.beginReceipt(scope);
  c.cancelReceipt(old.attempt);const check=c.beginReceipt(scope);
  assert.equal(c.settleReceipt(old.attempt,scope,observed,150),'invalid');
  assert.equal(c.settleReceipt(check.attempt,{...scope,sessionEpoch:'s2'},observed,150),'invalid');
  assert.equal(c.snapshot()?.phase,'checking');
  c.cancelReceipt(check.attempt);assert.equal(c.snapshot()?.phase,'uncertain');
});
test('newer catalog needs historical receipt, fresh scoped GET and explicit confirmation',()=>{
  const c=new StoServiceCatalogSave(),p=begin(c);c.settle(p.attempt,ack,150);
  const newer=decodeCatalogView({centerId:scope.centerId,kind:'catalog',revision:'3',fingerprint:'d'.repeat(64),
    items:[{...item,grossUnitKopecks:18000,revision:'3'}]},scope,210);
  assert.equal(c.reconcileNewer(scope,newer,211,true),false);
  const check=c.beginReceipt(scope);assert.equal(c.settleReceipt(check.attempt,scope,observed,200),'observed');
  assert.equal(catalogSaveNewerMatches(c.snapshot()!,scope,newer,211),true);
  assert.equal(c.reconcile(scope,newer,211),false);
  assert.equal(c.reconcileNewer(scope,newer,211,false),false);
  assert.equal(c.reconcileNewer(scope,{...newer,receivedAt:199},211,true),false);
  assert.equal(c.reconcileNewer(scope,newer,30210,true),false);
  assert.equal(c.reconcileNewer({...scope,authorityEpoch:'a2'},newer,211,true),false);
  assert.equal(c.reconcileNewer(scope,newer,211,true),true);assert.equal(c.snapshot(),null);
});
test('failed historical lookup never erases a prior valid acknowledgement or accepts inconsistent digest',()=>{
  const c=new StoServiceCatalogSave(),p=begin(c);c.settle(p.attempt,ack,150);
  const check=c.beginReceipt(scope);
  assert.equal(c.settleReceipt(check.attempt,scope,{...observed,fingerprint:'c'.repeat(64)},200),'invalid');
  assert.equal(c.snapshot()?.confirmation,'ack');assert.equal(c.snapshot()?.fingerprint,ack.fingerprint);
  const next=c.beginReceipt(scope);
  assert.equal(c.settleReceipt(next.attempt,scope,{kind:'not_observed',centerId:scope.centerId},201),'not_observed');
  assert.equal(c.snapshot()?.phase,'confirmed');
});
