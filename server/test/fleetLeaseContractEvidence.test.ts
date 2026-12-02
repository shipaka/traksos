import test from 'node:test';
import assert from 'node:assert/strict';
import {projectLeaseContractEvidence,type LeaseContractEvidence,type ContractEvidenceInput} from '../src/domain/fleetLeaseContractEvidence.js';
import {projectFleetLeaseDeadlines} from '../src/domain/fleetLeaseDeadline.js';

const row=(patch:Partial<LeaseContractEvidence>={}):LeaseContractEvidence=>({
  organizationId:'org',authorityEpoch:'epoch',vehicleId:'truck',vehicleEpoch:'v1',
  contractId:'contract',kind:'leasing',revision:1,state:'confirmed',
  startOn:'2026-01-01',endOn:'2027-01-01',assetOwnerPartyId:'lessor',fleetPartyId:'lessee',
  documentRevisionId:'doc1',maintenance:'fleet',repair:'shared',...patch
});
const input=(rows:LeaseContractEvidence[],patch:Partial<ContractEvidenceInput>={}):ContractEvidenceInput=>({
  organizationId:'org',authorityEpoch:'epoch',coverage:'complete',
  currentVehicles:new Map([['truck','v1']]),rows,...patch
});
const trusted=(r:Readonly<LeaseContractEvidence>)=>r.documentRevisionId==='doc'+r.revision;
test('exact verified revisions supply a redacted deadline and documented responsibilities',()=>{
  const result=projectLeaseContractEvidence(input([row({revision:2,documentRevisionId:'doc2',endOn:'2027-06-01',repair:'asset_owner'}),row()]),trusted);
  assert.equal(result.status,'complete');
  assert.deepEqual(result.responsibilities,[{contractId:'contract',vehicleId:'truck',revision:2,maintenance:'fleet',repair:'asset_owner'}]);
  assert.equal(result.revisions.length,2);
  assert.equal('documentRevisionId' in result.revisions[0]!,false);
  assert.equal('assetOwnerPartyId' in result.revisions[0]!,false);
  const old=projectFleetLeaseDeadlines({organizationId:'org',authorityEpoch:'epoch',coverage:'complete',
    asOf:'2026-12-01',from:'2026-12-01',to:'2027-02-01',revisions:result.revisions});
  assert.deepEqual(old,{status:'complete',items:[],unknown:0});
});
test('unverified or missing proof and verifier errors deny rather than infer',()=>{
  for(const candidate of [row({documentRevisionId:null}),row({documentRevisionId:'fake'})]){
    assert.equal(projectLeaseContractEvidence(input([candidate]),trusted).status,'unavailable');
  }
  assert.equal(projectLeaseContractEvidence(input([row()]),()=>{throw new Error('offline')}).status,'unavailable');
});
test('unconfirmed proposal cannot introduce effective dates or responsibility',()=>{
  const pending=row({revision:2,state:'unconfirmed',maintenance:'unknown',repair:'unknown',documentRevisionId:null});
  const result=projectLeaseContractEvidence(input([row(),pending]),trusted);
  assert.equal(result.status,'complete');
  assert.equal(result.revisions[1]?.endOn,null);
  assert.equal(result.responsibilities[0]?.repair,'unknown');
  assert.equal(projectLeaseContractEvidence(input([row(),{...pending,repair:'fleet'}]),trusted).status,'unavailable');
});
test('explicit verified termination suppresses deadlines, resurrection denied',()=>{
  const ended=row({revision:2,state:'ended',documentRevisionId:'doc2'});
  const result=projectLeaseContractEvidence(input([row(),ended]),trusted);
  assert.equal(result.status,'complete');
  assert.deepEqual(result.responsibilities,[]);
  assert.equal(projectLeaseContractEvidence(input([row(),ended,row({revision:3,documentRevisionId:'doc3'})]),trusted).status,'unavailable');
});
test('current organization and exact vehicle epoch, complete snapshot required',()=>{
  for(const bad of [input([row()],{coverage:'partial'}),input([row({organizationId:'foreign'})]),
    input([row({authorityEpoch:'old'})]),input([row()],{currentVehicles:new Map([['truck','v2']])})]){
    assert.equal(projectLeaseContractEvidence(bad,trusted).status,'unavailable');
  }
});
test('reject duplicate/gapped revision history and changed parties',()=>{
  for(const rows of [[row(),row()],[row(),row({revision:3,documentRevisionId:'doc3'})],
    [row(),row({revision:2,documentRevisionId:'doc2',assetOwnerPartyId:'other'})]]){
    assert.equal(projectLeaseContractEvidence(input(rows),trusted).status,'unavailable');
  }
});
test('strict date and party validation; unknown confirmed end remains unknown',()=>{
  for(const bad of [row({endOn:'2027-02-29'}),row({endOn:'2025-01-01'}),row({fleetPartyId:'lessor'})]){
    assert.equal(projectLeaseContractEvidence(input([bad]),trusted).status,'unavailable');
  }
  assert.equal(projectLeaseContractEvidence(input([row({endOn:null})]),trusted).status,'complete');
});
