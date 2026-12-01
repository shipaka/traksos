import test from 'node:test';
import assert from 'node:assert/strict';
import type {ComponentEvent} from '../src/domain/fleetComponentLifecycle.ts';
import {bridgeComponentFailures,failureCutoffMs,type ComponentFailureStream,type InstallationProof} from '../src/domain/partFailureComponentBridge.ts';
import {adaptPartHistory} from '../src/domain/partFailureEvidence.ts';
import {PartFailureComponentSource} from '../src/services/partFailureComponentSource.ts';
import type {AuthUser} from '../src/http/router.ts';

const part={manufacturerId:'maker',articleId:'A',variantId:'V1'};
const policy={part,metric:'days' as const,threshold:90,installedFrom:'2025-01-01',installedBefore:'2025-02-01',asOf:'2025-06-01'};
const ms=(s:string)=>Date.parse(s+'T12:00:00Z');
const base=(id:string,d:string)=>({id,actorId:'owner',atMs:ms(d),recordedAtMs:ms(d),odometerKm:1000,evidence:{sourceType:'inspection' as const,sourceRef:'proof'},reason:'recorded'});
const events:ComponentEvent[]=[
 {...base('reg','2025-01-01'),kind:'registered',component:{componentId:'c',kind:'aggregate',label:'part',manufacturer:'maker',article:'A',serial:null}},
 {...base('install','2025-01-02'),kind:'installed',componentId:'c',position:'A'},
 {...base('move','2025-01-03'),kind:'repositioned',moves:[{componentId:'c',position:'B'}]},
 {...base('remove','2025-02-10'),kind:'removed',componentId:'c'},
];
const proof=():InstallationProof=>({installationEventId:'install',componentId:'c',part,partVerified:true,installationConfirmed:true,historyCoverage:'complete',observations:[]});
const stream=(proofs:InstallationProof[]=[proof()]):ComponentFailureStream=>({scope:{organizationId:'fleet',vehicleId:'v1'},coverage:'complete',events,proofs});
const owner:AuthUser={id:'owner',phone:'',name:null,roles:['client'],status:'active',owner_id:null};

test('reposition never opens an installation; removal alone does not establish failure',()=>{
 const r=bridgeComponentFailures('fleet',policy,[stream()]);
 assert.equal(r.histories.length,1);
 assert.equal(r.histories[0].installationId,'install');
 assert.equal(adaptPartHistory(r.histories[0],policy.asOf,'days').observation,null);
});
test('independent verified failure before removal remains the first failure',()=>{
 const p=proof();
 p.observations=[{id:'failure',kind:'failure',confirmed:true,installationEventId:'install',componentId:'c',atMs:ms('2025-01-20'),recordedAtMs:ms('2025-01-21')}];
 const r=bridgeComponentFailures('fleet',policy,[stream([p])]);
 assert.equal(adaptPartHistory(r.histories[0],policy.asOf,'days').observation?.kind,'failure');
});
test('unresolved catalog identity suppresses complete cohort; no free-text fallback',()=>{
 assert.equal(bridgeComponentFailures('fleet',policy,[stream([])]).coverage,'partial');
 assert.equal(bridgeComponentFailures('fleet',policy,[stream([{...proof(),partVerified:false}])]).coverage,'partial');
});
test('rejects misbound proof and leaves out-of-mount failure unknown',()=>{
 assert.throws(()=>bridgeComponentFailures('fleet',policy,[stream([{...proof(),componentId:'other'}])]),/invalid_failure_proof_binding/);
 const p=proof();
 p.observations=[{id:'late',kind:'failure',confirmed:true,installationEventId:'install',componentId:'c',atMs:ms('2025-03-01'),recordedAtMs:ms('2025-03-01')}];
 const r=bridgeComponentFailures('fleet',policy,[stream([p])]);
 assert.equal(r.histories[0].historyCoverage,'partial');
 assert.equal(adaptPartHistory(r.histories[0],policy.asOf,'days').observation,null);
});
test('recorded odometer without independent epoch proof remains unknown',()=>{
 const r=bridgeComponentFailures('fleet',{...policy,metric:'km'},[stream()]);
 assert.equal(r.histories[0].mileage,null);
});
test('source refuses incomplete cohort and unfinished UTC date',async()=>{
 const cutoff=failureCutoffMs(policy.asOf);
 const reader={readAuthorized:async()=>({scopeId:'fleet',actorId:'owner',accessRevision:'v1',cutoffMs:cutoff,coverage:'complete' as const,expectedVehicleIds:['v1','v2'],streams:[stream()]}),stillAuthorized:async()=>true};
 const source=new PartFailureComponentSource(reader,()=>cutoff+1);
 assert.deepEqual(await source.readAuthorized(owner,'fleet',policy),{scopeId:'fleet',actorId:'owner',accessRevision:'v1',asOf:policy.asOf,coverage:'partial',histories:[]});
 assert.equal(await new PartFailureComponentSource(reader,()=>cutoff).readAuthorized(owner,'fleet',policy),null);
});
