import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FleetLeasePreferenceClient} from '../../web/src/screens/fleetLeasePreferenceClient.ts';
import {decodeLeasePreferenceCapability,discoverLeasePreferenceCapability,liveLeasePreferenceGrant,
  readBoundLeasePreferences,saveBoundLeasePreferences,type LeasePreferenceTransportDependencies}
  from '../../web/src/screens/fleetLeasePreferenceTransport.ts';

const actor='10000000-0000-4000-8000-000000000001';
const dto={capability:'fleet_lease_reminder_owner',actorId:actor,sessionEpoch:'a'.repeat(64),
  scopeEpoch:'b'.repeat(64),canEdit:true,validForMs:2000};
const lease=decodeLeasePreferenceCapability(dto,actor,1,100,200)!;
const grant=lease.grant,body={intent:'x'.repeat(48),expectedRevision:null,enabled:true,leadDays:[7]};
function fixture(){
  let now=100,current=true,response:unknown=dto;
  let onFetch=()=>{};
  const calls:{url:string;options:RequestInit}[]=[];
  const d:LeasePreferenceTransportDependencies={origin:'https://fleet.example',apiBase:'',token:'test-token',
    now:()=>now,isCurrent:()=>current,fetch:async(url,options)=>{
      calls.push({url,options});onFetch();return new Response(JSON.stringify(response),{status:200});
    }};
  return {d,calls,advance:(ms:number)=>{now+=ms;},invalidate:()=>{current=false;},
    onFetch:(f:()=>void)=>{onFetch=f;},respond:(v:unknown)=>{response=v;}};
}
test('capability decoder is exact and accounts for whole round trip',()=>{
  assert.equal(lease.expiresAt,2100);
  assert.deepEqual(liveLeasePreferenceGrant(lease,2099),grant);
  assert.equal(liveLeasePreferenceGrant(lease,2100),null);
  for(const payload of [{...dto,extra:true},{...dto,actorId:'wrong'},{...dto,canEdit:false},
    {...dto,validForMs:30_001},{...dto,scopeEpoch:'wrong'}]){
    assert.equal(decodeLeasePreferenceCapability(payload,actor,1,100,200),null);
  }
  assert.equal(decodeLeasePreferenceCapability(dto,actor,1,100,2100),null);
  assert.equal(decodeLeasePreferenceCapability(dto,actor,1,100,99),null);
});
test('explicit discovery uses canonical actor and duration without binding header',async()=>{
  const m=fixture();m.onFetch(()=>m.advance(500));
  const result=await discoverLeasePreferenceCapability(m.d,actor,2);
  assert.equal(result?.expiresAt,2100);assert.equal(result?.grant.generation,2);
  assert.equal(m.calls[0]?.url,'https://fleet.example/api/fleet/lease-reminder-capability');
  assert.equal(new Headers(m.calls[0]?.options.headers).has('x-traksos-lease-binding'),false);
});
test('GET and POST carry exact captured binding and bearer with no redirect or cookies',async()=>{
  const m=fixture();
  await readBoundLeasePreferences(m.d,grant);await saveBoundLeasePreferences(m.d,grant,body);
  for(const c of m.calls){
    assert.equal(c.url,'https://fleet.example/api/fleet/lease-reminder-preferences');
    const headers=new Headers(c.options.headers);
    assert.equal(headers.get('authorization'),'Bearer test-token');
    assert.equal(headers.get('x-traksos-lease-binding'),grant.sessionEpoch+'.'+grant.scopeEpoch);
    assert.equal(c.options.redirect,'error');assert.equal(c.options.credentials,'omit');
    assert.equal(c.options.cache,'no-store');assert.equal(c.options.referrerPolicy,'no-referrer');
  }
  assert.equal(m.calls[0]?.options.body,undefined);
  assert.deepEqual(JSON.parse(String(m.calls[1]?.options.body)),body);
});
test('wrong origin, insecure transport or malformed binding never dispatch',async()=>{
  const m=fixture();
  for(const apiBase of ['https://other.example','https://fleet.example/proxy','https://fleet.example/?x=1']){
    await assert.rejects(readBoundLeasePreferences({...m.d,apiBase},grant));
  }
  await assert.rejects(readBoundLeasePreferences({...m.d,origin:'http://fleet.example'},grant));
  await assert.rejects(readBoundLeasePreferences(m.d,{...grant,scopeEpoch:'wrong'}));
  assert.equal(m.calls.length,0);
});
test('old session after dispatch cannot accept response or retry mutation',async()=>{
  const m=fixture();m.onFetch(m.invalidate);
  await assert.rejects(saveBoundLeasePreferences(m.d,grant,body));
  await assert.rejects(readBoundLeasePreferences(m.d,grant));assert.equal(m.calls.length,1);
  const n=fixture();n.onFetch(()=>n.advance(2000));
  assert.equal(await discoverLeasePreferenceCapability(n.d,actor,2),null);
});
test('client forwards captured grant for both read and save rather than re-resolving scope',async()=>{
  const captured:unknown[]=[];
  const context={grant:{...grant},foreground:true,online:true,transportEpoch:1};
  const client=new FleetLeasePreferenceClient({context:()=>context,now:()=>200,
    read:async g=>{captured.push(g);return {value:{revision:null,enabled:false,leadDays:[]},intent:body.intent};},
    save:async(command,g)=>{captured.push(g,command);return {status:'saved',value:{
      revision:'10000000-0000-4000-8000-000000000002',enabled:true,leadDays:[7]}};}});
  assert.equal(await client.reload(),true);assert.equal(client.edit({enabled:true,leadDays:[7]}),true);
  assert.equal(await client.save(true),true);assert.deepEqual(captured,[grant,grant,body]);
  context.grant.scopeEpoch='c'.repeat(64);
  assert.deepEqual(captured,[grant,grant,body]);assert.equal(client.view().status,'unavailable');
});
