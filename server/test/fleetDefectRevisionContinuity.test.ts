import test from 'node:test';
import assert from 'node:assert/strict';
import {createDefectSheet,reviseDefectSheet,confirmDefectSheet} from '../src/domain/fleetDefectSheet.ts';
import {projectDefectRevisionContinuity} from '../src/domain/fleetDefectRevisionContinuity.ts';
import {DefectControlError} from '../src/domain/fleetUnresolvedDefectProjection.ts';
const t='2026-12-01T10:00:00Z', later='2026-12-01T12:00:00Z', now='2026-12-02T10:00:00Z';
const actor={actorId:'mechanic',ownerId:'owner',vehicleId:'truck',canEdit:true,canConfirm:true};
const access={organizationId:'org',ownerId:'owner',vehicleId:'truck',canRead:true};
const observed=(defectId='d1')=>({observedAt:t,outcome:'defects_recorded',
  defects:[{id:defectId,component:'Узел',description:'Замечание'}]});
const clean={observedAt:later,outcome:'no_defects_observed',defects:[]};
const a=createDefectSheet('sheet',observed(),actor,t);
const b=confirmDefectSheet(a,1,'Проверено',actor,t);
const c=reviseDefectSheet(b,2,observed('d2'),actor,later);
const d=confirmDefectSheet(c,3,'Проверено',actor,later);
const emptyDraft=reviseDefectSheet(b,2,clean,actor,later);
const emptyConfirmed=confirmDefectSheet(emptyDraft,3,'Проверено',actor,later);
const baseScope={organizationId:'org',ownerId:'owner',vehicleId:'truck',sheetId:'sheet'};
const link={...baseScope,from:{revision:2,defectId:'d1'},to:{revision:4,defectId:'d2'},
  evidenceId:'link1',verifiedBy:'reviewer',verifiedAt:later};
const plan={scope:{...baseScope,revision:2,defectId:'d1'},kind:'plan',eventId:'p1',
  sequence:1,at:t,actorId:'mechanic',reason:'Ремонт',responsibleId:'worker',dueAt:later};
const close=(revision:number,defectId:string,eventId:string,sequence=1)=>({
  scope:{...baseScope,revision,defectId},kind:'close',eventId,sequence,
  at:now,actorId:'mechanic',reviewerId:'reviewer',reason:'Проверено',evidenceId:'proof-'+eventId});
const h=(sheet:typeof a,events:readonly unknown[]=[],complete=true)=>sheet.status==='draft'
  ?{sheet}:{sheet,followup:{complete,events}};
const view=(revisions:ReturnType<typeof h>[],links:unknown[]=[],override={})=>
  projectDefectRevisionContinuity({access,sheetId:'sheet',expectedHead:revisions.length,
    revisionsComplete:true,linksComplete:true,revisions,links,now,...override});
test('clean newer confirmed revision never silently removes an older open defect',()=>{
  const result=view([h(a),h(b,[plan]),h(emptyDraft),h(emptyConfirmed)]);
  assert.equal(result.groups.length,1); assert.equal(result.groups[0]?.status,'overdue');
  assert.equal(result.groups[0]?.omittedFromLatestConfirmed,true);
  assert.equal(result.latestConfirmedRevision,4);
});
test('new unconfirmed draft leaves last confirmed observation intact',()=>{
  const result=view([h(a),h(b),h(emptyDraft)]);
  assert.equal(result.headIsDraft,true); assert.equal(result.latestConfirmedRevision,2);
  assert.equal(result.groups[0]?.status,'unresolved');
});
test('explicit equivalent references group without clearing prior pending deadline',()=>{
  const result=view([h(a),h(b,[plan]),h(c),h(d,[close(4,'d2','c2')])],[link]);
  assert.equal(result.groups.length,1); assert.equal(result.groups[0]?.occurrences.length,2);
  assert.equal(result.groups[0]?.status,'overdue');
  assert.equal(result.groups[0]?.earliestPendingDueAt,later.replace('Z','.000Z'));
});
test('every linked occurrence needs exact closure evidence',()=>{
  const result=view([h(a),h(b,[plan,close(2,'d1','c1',2)]),h(c),h(d,[close(4,'d2','c2')])],[link]);
  assert.equal(result.groups[0]?.status,'closure_confirmed');
  assert.equal(result.groups[0]?.earliestPendingDueAt,null);
});
test('reused identifier or identical description is not automatic equivalence',()=>{
  const same=reviseDefectSheet(b,2,observed(),actor,later);
  const confirmed=confirmDefectSheet(same,3,'Проверено',actor,later);
  assert.equal(view([h(a),h(b),h(same),h(confirmed)]).groups.length,2);
});
test('incomplete prior events cannot be overwritten by later closure',()=>{
  const result=view([h(a),h(b,[],false),h(c),h(d,[close(4,'d2','c2')])],[link]);
  assert.equal(result.historyComplete,false); assert.equal(result.groups[0]?.status,'history_unavailable');
});
test('missing revision inventory, missing links and invalid revision chain fail closed',()=>{
  assert.throws(()=>view([h(a),h(b)],[],{revisionsComplete:false}),DefectControlError);
  assert.throws(()=>view([h(a),h(b)],[],{linksComplete:false}),DefectControlError);
  assert.throws(()=>view([h(a),h(d)]),DefectControlError);
  assert.throws(()=>view([h(a),h({...b,ownerId:'other'})]),DefectControlError);
});
test('foreign, duplicate, backwards and unknown continuity links rejected',()=>{
  const r=[h(a),h(b),h(c),h(d)];
  for(const links of [[{...link,organizationId:'other'}],[link,link],
    [{...link,from:link.to,to:link.from}],[{...link,to:{revision:4,defectId:'missing'}}]])
    assert.throws(()=>view(r,links),DefectControlError);
});

test('empty confirmed observation with unknown history does not prove completeness',()=>{
  const result=view([h(a),h(b),h(emptyDraft),h(emptyConfirmed,[],false)]);
  assert.equal(result.historyComplete,false);
  assert.equal(result.groups[0]?.status,'unresolved');
});
