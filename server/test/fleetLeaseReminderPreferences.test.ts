import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {saveLeaseReminderPreferences as save,readLockedLeaseReminderPolicy as policy,
  type LeasePreferenceScope,type LeasePreferenceCommand} from '../src/services/fleetLeaseReminderPreferences.ts';

const recipientId='10000000-0000-4000-8000-000000000001';
const scope:LeasePreferenceScope={organizationId:'org-a',authorityEpoch:'epoch-a',recipientId};
const caller={actorId:recipientId,sessionHash:'a'.repeat(64)};
const optIn:LeasePreferenceCommand={expectedRevision:null,enabled:true,leadDays:[7,0,30]};
type Row={organization_id:string;recipient_id:string;authority_epoch:string;revision:string;enabled:boolean;lead_days:number[]};
function fixture(){
  let stored:Row|null=null,current={...scope},denied=false,failAfterWrite=false,invalidAck=false;
  const events:string[]=[];
  let checks=0;
  function connection(get:()=>Row|null,set:(r:Row)=>void):Queryable{
    return {query:async(sql:string,p:unknown[]=[])=>{
      if(sql.startsWith('set local'))return [];
      if(sql.startsWith('select organization_id')){
        assert.deepEqual(p,[scope.organizationId,recipientId]);events.push('read');
        const r=get();return r?[{...r}]:[];
      }
      events.push('write');
      const previous=get();
      if(sql.startsWith('update')){
        assert.equal(previous?.revision,p[6]);assert.equal(previous?.authority_epoch,p[7]);
      }else if(previous)return [];
      const next={organization_id:String(p[0]),recipient_id:String(p[1]),authority_epoch:String(p[2]),
        revision:String(p[3]),enabled:Boolean(p[4]),lead_days:[...(p[5] as number[])]};
      set(next);return [invalidAck?{...next,revision:'bad'}:next];
    }} as unknown as Queryable;
  }
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    let draft=stored;checks=0;
    const out=await fn(connection(()=>draft,r=>{draft=r;}));
    stored=draft;return out;
  }} as unknown as Db;
  const authority={
    lock:async(_q:Queryable,c:typeof caller)=>{assert.deepEqual(c,caller);events.push('lock');return denied?null:current;},
    stillCurrent:async()=>{events.push('fence');return !(failAfterWrite&&++checks>=2);}
  };
  return {db,authority,events,stored:()=>stored,changeEpoch:()=>{current={...current,authorityEpoch:'epoch-b'};},
    deny:()=>{denied=true;},revoke:()=>{failAfterWrite=true;},badAck:()=>{invalidAck=true;},
    policy:(s=scope)=>policy(connection(()=>stored,()=>{throw Error('unexpected write');}),s)};
}
const write=(m:ReturnType<typeof fixture>,c=optIn,s=scope)=>save(m.db,caller,s,c,m.authority);
test('missing consent defaults off; explicit opt-in stores normalized policy',async()=>{
  const m=fixture();assert.deepEqual(await m.policy(),{...scope,revision:'disabled',enabled:false,leadDays:[]});
  const out=await write(m);assert.equal(out.status,'saved');
  assert.deepEqual((await m.policy()).leadDays,[0,7,30]);assert.equal((await m.policy()).enabled,true);
  assert.match((await m.policy()).revision,/^[a-f0-9-]{36}$/);
});
test('stale expected revision returns conflict without overwriting',async()=>{
  const m=fixture();await write(m);const before=m.stored();
  assert.equal((await write(m)).status,'conflict');assert.deepEqual(m.stored(),before);
});
test('opt-out is a new revision and suppresses future policy',async()=>{
  const m=fixture();await write(m);const previous=m.stored()!.revision;
  assert.equal((await write(m,{expectedRevision:previous,enabled:false,leadDays:[]})).status,'saved');
  const current=await m.policy();assert.equal(current.enabled,false);assert.notEqual(current.revision,previous);
});
test('new epoch does not inherit consent or accept stale scope',async()=>{
  const m=fixture();await write(m);m.changeEpoch();
  const next={...scope,authorityEpoch:'epoch-b'};
  assert.equal((await m.policy(next)).enabled,false);
  assert.equal((await write(m)).status,'unavailable');
  assert.equal((await write(m,optIn,next)).status,'saved');
  assert.equal((await m.policy(next)).enabled,true);
});
test('invalid days and non-self scope never lock or write',async()=>{
  const m=fixture();
  for(const c of [{...optIn,leadDays:[7,7]},{...optIn,leadDays:[367]},
    {...optIn,leadDays:[]},{...optIn,enabled:false}]){
    assert.equal((await write(m,c)).status,'unavailable');
  }
  assert.equal((await write(m,optIn,{...scope,recipientId:'10000000-0000-4000-8000-000000000002'})).status,'unavailable');
  assert.deepEqual(m.events,[]);
});
test('authority denial does not read preference data',async()=>{
  const m=fixture();m.deny();assert.equal((await write(m)).status,'unavailable');
  assert.deepEqual(m.events,['lock']);assert.equal(m.stored(),null);
});
test('revocation or invalid write acknowledgement rolls back',async()=>{
  for(const fail of ['revoke','badAck'] as const){
    const m=fixture();m[fail]();assert.equal((await write(m)).status,'unavailable');assert.equal(m.stored(),null);
  }
});
