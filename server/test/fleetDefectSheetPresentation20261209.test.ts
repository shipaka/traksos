import test from 'node:test';
import assert from 'node:assert/strict';
import { defectSheetDate, defectMileageError, defectDraftChanged, defectReceiptMatches } from '../../web/src/screens/fleetDefectSheetPresentation20261209.ts';
import { formFrom, makeWrite, type Revision } from '../../web/src/screens/fleetDefectSheetModel.ts';

const previous:Revision={sheetId:'sheet-a',ownerId:'owner-a',vehicleId:'vehicle-a',revision:3,previousRevision:2,status:'draft',
  observation:{observedAt:'2026-12-09T08:30:00Z',odometerKm:120000,outcome:'defects_recorded',
    defects:[{id:'d1',component:'Фара',description:'Не работает',photoIds:[]}]},
  observedBy:'owner-a',changedBy:'owner-a',changedAt:'2026-12-09T08:31:00Z',confirmation:null};
test('display has explicit Moscow time; mileage validation matches allowed field',()=>{
  assert.match(defectSheetDate(previous.observation.observedAt),/11:30.*МСК/);
  assert.equal(defectSheetDate('invalid'),'Дата недоступна');
  for(const s of ['','0','120000','100000000']) assert.equal(defectMileageError(s),'');
  for(const s of ['120 000','-1','1.5','100000001','1e3']) assert.notEqual(defectMileageError(s),'');
});
test('draft discard distinguishes initial, changed and confirmation note',()=>{
  const initial=formFrom(previous.observation);
  assert.equal(defectDraftChanged(initial,initial,'',false),false);
  assert.equal(defectDraftChanged(initial,{...initial,note:'new'},'',false),true);
  assert.equal(defectDraftChanged(initial,initial,'reason',true),true);
});
test('confirm rejects old draft, wrong scope, wrong content and mismatched note',()=>{
  const request=makeWrite('POST','/confirm','request-a',{expectedRevision:3,note:'checked'});
  const confirmed:Revision={...previous,status:'confirmed',revision:4,previousRevision:3,confirmation:{by:'owner-a',at:'2026-12-09T08:40:00Z',note:'checked'}};
  const match=(item:Revision)=>defectReceiptMatches({item,replayed:false},previous.vehicleId,previous,true,request);
  assert.equal(match(confirmed),true);
  assert.equal(match(previous),false);
  assert.equal(match({...confirmed,sheetId:'other'}),false);
  assert.equal(match({...confirmed,ownerId:'other'}),false);
  assert.equal(match({...confirmed,vehicleId:'other'}),false);
  assert.equal(match({...confirmed,observation:{...confirmed.observation,odometerKm:2}}),false);
  assert.equal(match({...confirmed,confirmation:{...confirmed.confirmation!,note:'other'}}),false);
  assert.equal(defectReceiptMatches(undefined,previous.vehicleId,previous,true,request),false);
});
test('revision and create accept normalized instant but reject different observation',()=>{
  const request=makeWrite('PUT','/sheet','request-b',{expectedRevision:3,observation:previous.observation});
  const revised:Revision={...previous,revision:4,previousRevision:3,observation:{...previous.observation,observedAt:'2026-12-09T08:30:00.000Z'}};
  assert.equal(defectReceiptMatches({item:revised,replayed:true},previous.vehicleId,previous,false,request),true);
  assert.equal(defectReceiptMatches({item:{...revised,observation:{...revised.observation,defects:[]}},replayed:true},previous.vehicleId,previous,false,request),false);
  const created:Revision={...previous,revision:1,previousRevision:null};
  const create=makeWrite('POST','/sheets','request-c',{observation:previous.observation});
  assert.equal(defectReceiptMatches({item:created,replayed:false},previous.vehicleId,undefined,false,create),true);
  assert.equal(defectReceiptMatches({item:revised,replayed:false},previous.vehicleId,undefined,false,create),false);
});
