import test from 'node:test';
import assert from 'node:assert/strict';
import {miniDiagnosticEvidence,summarizeMiniDiagnosticReads,validOfflineEvidence,miniIdentityDecision,buildMiniHistoryWindow} from '../src/domain/miniDiagnosticEvidence.ts';
import {sharedSummary,shareSelection} from '../src/services/miniSharing.ts';
import {privateReport,registerMiniSubscriptions} from '../src/services/miniSubscriptions.ts';
import {Router} from '../src/http/router.ts';
import type {Db} from '../src/db/index.ts';
const id='12345678-1234-4234-8234-123456789abc';
const base={version:1,source:'MANUAL_IMPORT',adapter:{model:'Autocom (declared)'},ecu:{system:'ENGINE',protocol:'J1939',address:'SA 0'},events:[{
 kind:'READ',at:100000,result:'COMPLETE',scope:'ACTIVE',faults:[{code:{format:'J1939',spn:94,fmi:3},status:'ACTIVE',ecuOccurrence:7}]
}]};
const parsed=()=>miniDiagnosticEvidence.parse(base);
const report={id,accountId:id,observedAt:100000,vehicle:'TRUCK',maker:'Scania',model:'R',blockLabel:'ENGINE',part:'',route:'TRUCK_PORT',format:'J1939_DM1',origin:'AUTOCOM',outcome:'DECODED',kind:'OFFLINE_IMPORT',details:[],apkVersion:2,location:null};
test('existing private report accepts optional structured manual DM evidence',()=>{
 assert.equal(privateReport.safeParse(report).success,true);
 assert.equal(privateReport.safeParse({...report,diagnosticEvidence:base}).success,true);
 assert.equal(privateReport.safeParse({...report,format:'J1939_DM2',diagnosticEvidence:base}).success,false);
 assert.equal(privateReport.safeParse({...report,observedAt:100001,diagnosticEvidence:base}).success,false);
});
test('offline API cannot claim live, demo or clear events',()=>{
 for(const source of ['DEVICE_REPORTED','DEMO'])assert.equal(privateReport.safeParse({...report,diagnosticEvidence:{...base,source}}).success,false);
 const clear={...base,events:[{kind:'CLEAR',at:100000,beforeReportId:id,result:'ACKNOWLEDGED'}]};
 assert.equal(miniDiagnosticEvidence.safeParse(clear).success,true);
 assert.equal(privateReport.safeParse({...report,diagnosticEvidence:clear}).success,false);
});
test('no response never implies no faults; scope and code range validated',()=>{
 const e=base.events[0];
 for(const patch of [{result:'NO_RESPONSE'},{scope:'UNKNOWN'},{scope:'STORED'}]){
  assert.equal(miniDiagnosticEvidence.safeParse({...base,events:[{...e,...patch}]}).success,false);
 }
 assert.equal(miniDiagnosticEvidence.safeParse({...base,events:[{...e,result:'NO_RESPONSE',faults:[]}]}).success,true);
 assert.equal(miniDiagnosticEvidence.safeParse({...base,events:[{...e,faults:[{...e.faults[0],code:{format:'J1939',spn:524288,fmi:3}}]}]}).success,false);
});
test('ECU dates need provenance and cannot be reversed',()=>{
 const e=base.events[0],f=e.faults[0];
 for(const patch of [{ecuFirstAt:1},{ecuFirstAt:2,ecuLastAt:1,ecuTimeEvidence:'OEM record'}]){
  assert.equal(miniDiagnosticEvidence.safeParse({...base,events:[{...e,faults:[{...f,...patch}]}]}).success,false);
 }
});
test('trend counts distinct reports and preserves ECU counter separately',()=>{
 const a=parsed(),b=parsed();
 b.events[0].at=200000;
 if(b.events[0].kind!=='READ')throw Error('test');
 b.events[0].faults[0].ecuOccurrence=9;
 const summary=summarizeMiniDiagnosticReads([{id:'first',evidence:a},{id:'first',evidence:a},{id:'second',evidence:b}],'MANUAL_IMPORT');
 assert.deepEqual(summary,[{code:'J1939:94:3',firstObservedAt:100000,lastObservedAt:200000,readCount:2,lastStatus:'ACTIVE',ecuOccurrence:9}]);
});
test('clear ACK or silent report cannot establish that the fault is repaired',()=>{
 const a=parsed(),b=miniDiagnosticEvidence.parse({...base,events:[{kind:'CLEAR',at:200000,beforeReportId:id,result:'ACKNOWLEDGED'}]});
 const result=summarizeMiniDiagnosticReads([{id:'read',evidence:a},{id:'clear',evidence:b}],'MANUAL_IMPORT');
 assert.equal(result[0].lastObservedAt,100000);
 assert.equal(result[0].lastStatus,'ACTIVE');
 assert.equal(validOfflineEvidence(b,200000,'J1939_DM1'),false);
});
test('demo and unverified client source never join manual aggregates',()=>{
 const a=parsed(),demo=miniDiagnosticEvidence.parse({...base,source:'DEMO'});
 assert.equal(summarizeMiniDiagnosticReads([{id:'a',evidence:a},{id:'d',evidence:demo}],'MANUAL_IMPORT')[0].readCount,1);
});

test('vehicle association and unique ECU identity are separate decisions',()=>{
 const x={assetAuthorized:true,assetConfirmed:true,source:'DEVICE_REPORTED' as const,profileValidated:true,identifierKind:'SERIAL' as const,identifier:'ABC123',conflict:false};
 assert.equal(miniIdentityDecision(x),'ECU_CANDIDATE');
 assert.equal(miniIdentityDecision({...x,assetAuthorized:false}),'UNASSIGNED');
 assert.equal(miniIdentityDecision({...x,source:'MANUAL_IMPORT'}),'VEHICLE_ONLY');
 assert.equal(miniIdentityDecision({...x,identifierKind:'PART'}),'VEHICLE_ONLY');
 assert.equal(miniIdentityDecision({...x,identifierKind:'ADDRESS'}),'VEHICLE_ONLY');
 assert.equal(miniIdentityDecision({...x,identifier:'FFFFFFFF'}),'VEHICLE_ONLY');
 assert.equal(miniIdentityDecision({...x,conflict:true}),'IDENTITY_CONFLICT');
});
test('summary separates declared bus and context, never publishes unique serial',()=>{
 const a=parsed(),b=parsed();a.ecu.serial='PRIVATE-SERIAL';b.ecu.bus='CAN2';b.ecu.serial='PRIVATE-SERIAL';
 const result=buildMiniHistoryWindow([{id:'b',observed_at:new Date(200000),route:'TRUCK_PORT',evidence:b},{id:'a',observed_at:new Date(100000),route:'TRUCK_PORT',evidence:a}]);
 assert.equal(result.groupCount,2);
 assert.equal(result.identity,'DECLARED_CONTEXT_ONLY');
 assert.equal(JSON.stringify(result).includes('PRIVATE-SERIAL'),false);
});
test('structured fault sharing is explicit and allowlisted',()=>{
 const p={...report,details:['Report'],diagnosticEvidence:{...base,adapter:{model:'Autocom',installationId:id},ecu:{...base.ecu,serial:'PRIVATE-SERIAL'}}};
 assert.equal('faults' in sharedSummary(p,[0]),false);
 const shared=sharedSummary(p,[0],true);
 assert.deepEqual(shared.faults,[{code:'J1939:94:3',status:'ACTIVE',ecuOccurrence:7}]);
 assert.equal(JSON.stringify(shared).includes('PRIVATE-SERIAL'),false);
 assert.equal(JSON.stringify(shared).includes('installationId'),false);
 assert.throws(()=>sharedSummary({...p,diagnosticEvidence:{...base,source:'DEMO'}},[0],true));
 assert.equal(shareSelection.safeParse({indices:[0],includeFaults:true}).success,true);
});
test('history endpoints reuse private account authentication',()=>{
 const r=new Router();registerMiniSubscriptions(r,{} as Db);
 assert.equal(r.match('GET','/api/me/mini-history-summary')?.route.auth,true);
 assert.equal(r.match('GET','/api/mini/history-summary')?.route.auth,false); // dedicated subscription credential
});
