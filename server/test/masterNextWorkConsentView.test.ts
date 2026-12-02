import test from 'node:test';
import assert from 'node:assert/strict';
import {MasterNextWorkConsentView,decodeConsent,type ConsentGrant,type ConsentIntent} from '../../web/src/screens/masterNextWorkConsentView.ts';
const grant={actorId:'00000000-0000-4000-8000-000000000001',sessionMarker:'local',generation:1};
const current={kind:'current' as const,enabled:false,effective:false,revision:0,termsVersion:'v1',acceptedTermsVersion:null,canEnable:true};
const intent={enabled:true,expectedRevision:0,termsVersion:'v1'};
function harness(opts:{read?:unknown;write?:unknown;defer?:boolean;fail?:boolean}={}){
  let g:ConsentGrant|null=grant,now=100,resolve:((x:unknown)=>void)|undefined;
  const calls:unknown[]=[];
  const svc=new MasterNextWorkConsentView({grant:()=>g,now:()=>now,
    read:async()=>{calls.push('read');return opts.read??current;},
    write:async(i:Readonly<ConsentIntent>)=>{calls.push(i);if(opts.fail)throw Error('network');
      if(opts.defer)return new Promise(r=>{resolve=r;});
      return opts.write??{kind:'saved',enabled:i.enabled,revision:i.expectedRevision+1,termsVersion:i.termsVersion};},
    invalidateHint:()=>{calls.push('invalidate');}},1000);
  return {svc,calls,setGrant:(x:ConsentGrant|null)=>{g=x;},setTime:(x:number)=>{now=x;},
    finish:(x:unknown)=>{assert.ok(resolve);resolve(x);}};
}
test('strict T14 snapshot rejects extra fields and inconsistent effective status',()=>{
  assert.deepEqual(decodeConsent(current),current);
  for(const x of [{...current,secret:'x'},{...current,effective:true},{...current,revision:1},
    {...current,enabled:true},{...current,revision:'0'}])assert.equal(decodeConsent(x),null);
});
test('explicit confirmation, exact revision and terms required before any write',async()=>{
  const h=harness();await h.svc.load();
  for(const [i,confirmed] of [[intent,false],[{...intent,expectedRevision:1},true],
    [{...intent,termsVersion:'old'},true]] as const)await h.svc.change(i,confirmed);
  assert.deepEqual(h.calls,['read']);
  await h.svc.change(intent,true);
  assert.deepEqual(h.calls,['read','invalidate',intent]);
  assert.equal(h.svc.state().kind,'saved');
});
test('withdrawal allowed when rollout disabled or accepted terms outdated',async()=>{
  const h=harness({read:{...current,enabled:true,revision:2,acceptedTermsVersion:'old',canEnable:false}});
  await h.svc.load();await h.svc.change({...intent,expectedRevision:2},true);
  assert.deepEqual(h.calls,['read']);
  await h.svc.change({enabled:false,expectedRevision:2,termsVersion:'v1'},true);
  assert.deepEqual(h.calls,['read','invalidate',{enabled:false,expectedRevision:2,termsVersion:'v1'}]);
});
test('unknown or conflicting write never becomes optimistic current or auto-retries',async()=>{
  for(const opts of [{fail:true},{write:{kind:'unknown'}},{write:{kind:'conflict'}},{write:{kind:'saved',enabled:true,revision:2,termsVersion:'v1'}}]){
    const h=harness(opts);await h.svc.load();await h.svc.change(intent,true);
    assert.ok(['unknown','conflict'].includes(h.svc.state().kind));
    await h.svc.change(intent,true);assert.equal(h.calls.length,3);
    await h.svc.load();assert.equal(h.svc.state().kind,'current');assert.equal(h.calls.length,4);
  }
});
test('session replacement invalidates pending response and blocks parallel write',async()=>{
  const h=harness({defer:true});await h.svc.load();const task=h.svc.change(intent,true);
  assert.equal(h.svc.state().kind,'saving');await h.svc.change(intent,true);
  h.svc.invalidate();h.setGrant({...grant,generation:2});await h.svc.load();
  h.finish({kind:'saved',enabled:true,revision:1,termsVersion:'v1'});
  assert.equal((await task).kind,'idle');assert.deepEqual(h.calls,['read','invalidate',intent]);
});
test('expired or rolled-back local clock never permits stale confirmation',async()=>{
  for(const now of [1100,99]){
    const h=harness();await h.svc.load();h.setTime(now);await h.svc.change(intent,true);
    assert.deepEqual(h.calls,['read']);assert.equal(h.svc.state().kind,'idle');
  }
});
test('unknown read differs from known disabled and cannot authorize enable',async()=>{
  const h=harness({read:{kind:'unknown'}});await h.svc.load();await h.svc.change(intent,true);
  assert.equal(h.svc.state().kind,'unknown');assert.deepEqual(h.calls,['read']);
});

const terms={version:'v1',text:'Approved text'};
test('same-version text replacement invalidates confirmation before dispatch',async()=>{
  const h=harness();await h.svc.load();const c=h.svc.prepare(true,terms);assert.ok(c);
  assert.equal(h.svc.confirmationCurrent(c,{...terms,text:'Different text'}),false);
  await h.svc.changePrepared(c,{...terms,text:'Different text'});assert.deepEqual(h.calls,['read']);
});
test('new explicit read retires old confirmation even with identical snapshot',async()=>{
  const h=harness();await h.svc.load();const c=h.svc.prepare(true,terms);assert.ok(c);
  await h.svc.load();await h.svc.changePrepared(c,terms);assert.deepEqual(h.calls,['read','read']);
  const next=h.svc.prepare(true,terms);assert.ok(next);await h.svc.changePrepared(next,terms);
  assert.deepEqual(h.calls,['read','read','invalidate',intent]);assert.equal(h.svc.state().kind,'saved');
});
test('withdrawal does not require accepted new terms text or infer current state from receipt',async()=>{
  const h=harness({read:{...current,enabled:true,revision:2,acceptedTermsVersion:'old',canEnable:false}});
  await h.svc.load();const c=h.svc.prepare(false,null);assert.ok(c);
  await h.svc.changePrepared(c,null);assert.equal(h.svc.state().kind,'saved');
  assert.deepEqual(h.calls,['read','invalidate',{enabled:false,expectedRevision:2,termsVersion:'v1'}]);
  await h.svc.changePrepared(c,null);assert.equal(h.calls.length,3);
});
test('last safe revision is reserved for withdrawal in UI and coordinator',async()=>{
  const r={...current,enabled:true,revision:Number.MAX_SAFE_INTEGER-1,acceptedTermsVersion:'old'};
  const h=harness({read:r});await h.svc.load();
  assert.equal(h.svc.prepare(true,terms),null);assert.ok(h.svc.prepare(false,null));
  await h.svc.change({...intent,expectedRevision:r.revision},true);assert.deepEqual(h.calls,['read']);
});
test('cancel and expired local snapshot invalidate prepared confirmation',async()=>{
  for(const cancel of [true,false]){
    const h=harness();await h.svc.load();const c=h.svc.prepare(true,terms);assert.ok(c);
    if(cancel)h.svc.cancel();else h.setTime(1100);
    await h.svc.changePrepared(c,terms);assert.deepEqual(h.calls,['read']);
  }
});
