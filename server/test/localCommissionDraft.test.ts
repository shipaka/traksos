import test from 'node:test';
import assert from 'node:assert/strict';
import {localCampaignWindows,matchesLocalDraft,localDraftsOverlap,previewLocalCampaign,type LocalCampaignDraft} from '../src/domain/localCommissionDraft.ts';
import {registerLocalCommissionPreview} from '../src/http/localCommissionPreviewRoutes.ts';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
import {config} from '../src/config.ts';
const ms=(s:string)=>Date.parse(s+'+03:00');
const d:LocalCampaignDraft={service:'tow',region:'lo',zone:'gat',fromMs:ms('2026-12-02T01:00:00'),
  untilMs:ms('2026-12-03T03:00:00'),hours:{fromHour:22,untilHour:6},workerRateBps:0,reason:'Night availability experiment'};
const order=(time:string)=>({service:'tow',region:'lo',zone:'gat',createdAtMs:ms(time)});
test('midnight and clipping: actual Moscow hour, half-open endpoints',()=>{
  assert.deepEqual(localCampaignWindows(d),[{fromMs:d.fromMs,untilMs:ms('2026-12-02T06:00:00')},
    {fromMs:ms('2026-12-02T22:00:00'),untilMs:d.untilMs}]);
  assert.equal(matchesLocalDraft(d,order('2026-12-02T01:00:00')),true);
  assert.equal(matchesLocalDraft(d,order('2026-12-02T06:00:00')),false);
  assert.equal(matchesLocalDraft(d,order('2026-12-03T03:00:00')),false);
  assert.equal(matchesLocalDraft(d,{...order('2026-12-02T01:00:00'),zone:'tos'}),false);
  assert.equal(matchesLocalDraft(d,{...order('2026-12-02T01:00:00'),region:null}),false);
});
test('local overlap only same service/region/zone and actual intersecting time',()=>{
  assert.equal(localDraftsOverlap(d,{...d,hours:{fromHour:6,untilHour:22}}),false);
  assert.equal(localDraftsOverlap(d,{...d,hours:{fromHour:5,untilHour:7}}),true);
  assert.equal(localDraftsOverlap(d,{...d,zone:'tos'}),false);
  assert.equal(localDraftsOverlap(d,{...d,service:'diag'}),false);
});
test('existing global and matching service campaigns block preview; adjacent windows do not',()=>{
  const existing=[{id:'global',service:null,fromMs:d.fromMs,untilMs:d.untilMs},
    {id:'other',service:'diag',fromMs:d.fromMs,untilMs:d.untilMs},
    {id:'day',service:'tow',fromMs:ms('2026-12-02T06:00:00'),untilMs:ms('2026-12-02T22:00:00')}];
  const p=previewLocalCampaign(d,existing,true);
  assert.equal(p.status,'preview');assert.deepEqual(p.conflicts,['global']);
  assert.equal(p.rateApplied,false);assert.equal(p.activationSupported,false);assert.equal(p.clientFeeChanged,false);
  assert.equal(previewLocalCampaign(d,existing,false).status,'unknown');
  assert.equal(previewLocalCampaign(d,[existing[0],existing[0]],true).status,'unknown');
});
test('reject out of scope zones, rate above 5%, same hour and too long; 5% valid',()=>{
  for(const x of [{...d,workerRateBps:501},{...d,zone:'spb'},{...d,hours:{fromHour:22,untilHour:22}},
    {...d,untilMs:d.fromMs+32*86400000}])assert.throws(()=>localCampaignWindows(x));
  assert.equal(previewLocalCampaign({...d,workerRateBps:500},[],true).status,'preview');
});
test('preview default off, only admin read endpoint and no activation route',()=>{
  const r=new Router();registerLocalCommissionPreview(r,{driver:'pg'} as Db);
  assert.ok(r.match('GET','/api/admin/commission-local-preview/availability'));
  assert.equal(r.match('POST','/api/admin/commission-local-preview'),null);
  const a=new Router();registerLocalCommissionPreview(a,{driver:'pg'} as Db,true);
  if(!config.sandboxInstance)assert.deepEqual(a.match('POST','/api/admin/commission-local-preview')?.route.auth,['admin']);
  assert.equal(a.match('POST','/api/admin/commission-local-preview/activate'),null);
});
