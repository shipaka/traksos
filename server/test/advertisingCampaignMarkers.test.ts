import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAdvertisingCampaignResolver as create} from '../src/domain/advertisingCampaignMarkers.ts';
import {calculateAdvertisingChannelMetrics} from '../src/domain/advertisingChannelMetrics.ts';

const id = '3b241101-e2bb-4255-8caf-4136c566a962';
const other = '8a241101-e2bb-4255-8caf-4136c566a962';
const markers = {source:'search',medium:'cpc',campaign:'launch_spb'};
const registry = [{...markers,campaignId:id}];
const evidence = {kind:'markers',markers};

test('consent and excluded traffic are fail-closed, no source returned',()=>{
  const r=create(registry);
  assert.equal(r.resolve(false,false,evidence),null);
  assert.equal(r.resolve(true,true,evidence),null);
  assert.equal(r.resolve(undefined as unknown as boolean,false,evidence),null);
  assert.equal(r.resolve(true,undefined as unknown as boolean,evidence),null);
});
test('exact registered labels resolve only opaque ID; explicit direct differs from unknown',()=>{
  const r=create(registry);
  assert.equal(r.resolve(true,false,evidence),id);
  assert.equal(r.resolve(true,false,{kind:'direct'}),'direct');
  assert.equal(r.resolve(true,false,{kind:'unknown'}),'unknown');
  assert.equal(r.resolve(true,false,null),'unknown');
  assert.equal(r.resolve(true,false,{kind:'markers',markers:{...markers,campaign:'missing'}}),'unknown');
  assert.equal(r.resolve(true,false,{kind:'markers',markers:{...markers,source:'Search'}}),'unknown');
  assert.equal(r.resolve(true,false,{kind:'direct',markers}),'unknown');
});
test('malformed, partial, URL and private extra metadata never echo',()=>{
  const r=create(registry);
  for(const bad of [
    {kind:'markers',markers:{source:'search',medium:'cpc'}},
    {kind:'markers',markers:{...markers,source:'https://example.invalid/?token=private'}},
    {kind:'markers',markers:{...markers,email:'private@example.invalid'}},
    {...evidence,referrer:'https://example.invalid'},
    {kind:'markers',markers:{...markers,campaign:'a'.repeat(49)}},
  ]) assert.equal(r.resolve(true,false,bad),'unknown');
});
test('registry rejects conflicting aliases, rejects unknown fields, copies valid aliases',()=>{
  assert.throws(()=>create([...registry,{...markers,campaignId:other}]),/Duplicate/);
  assert.throws(()=>create([...registry,...registry]),/Duplicate/);
  assert.throws(()=>create([{...registry[0],url:'https://example.invalid'}]),/Invalid/);
  assert.throws(()=>create([{...registry[0],campaignId:'private@example.invalid'}]),/Invalid/);
  const input=[...registry,{...registry[0],campaign:'another'}];
  const r=create(input);
  input[0]={...input[0],campaignId:other};
  assert.equal(r.resolve(true,false,evidence),id);
  assert.equal(r.resolve(true,false,{kind:'markers',markers:{...markers,campaign:'another'}}),id);
  assert.deepEqual(r.campaignIds,[id]);
  assert.equal(Object.isFrozen(r.campaignIds),true);
});
test('resolved source is compatible with existing aggregate contract without raw markers',()=>{
  const r=create(registry);
  const bucket=r.resolve(true,false,evidence);
  const rows=calculateAdvertisingChannelMetrics([{bucket,visits:1,registrations:null,
    submittedOrders:null,paidOrders:null,netCommissionKopecks:null,adCostKopecks:null}],r.campaignIds);
  assert.equal(rows[0].bucket,id);
  assert.doesNotMatch(JSON.stringify(rows),/launch_spb|search|cpc/);
});
