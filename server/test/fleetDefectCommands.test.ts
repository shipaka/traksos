import {test} from 'node:test';
import assert from 'node:assert/strict';
import {possibleActions,buildDefectCommand,parseMoscowDeadline,type Choices,type ActionDraft} from '../../web/src/screens/fleetDefectCommands.ts';
import type {DefectSummary} from '../../web/src/screens/fleetDefectView.ts';
const uuid=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const choices:Choices={assignees:[{id:uuid(1),label:'Механик'}],repairs:[],repairEvidence:[],verificationEvidence:[{id:uuid(2),label:'Проверка'}]};
const defect:DefectSummary={defectId:uuid(3),description:'Дефект',status:'open',priority:'critical',responsibleId:uuid(1),dueMs:null,overdue:false,lastEventAtMs:0,version:3};
const draft:ActionDraft={kind:'reported',note:'  Неисправность  ',priority:'',ref:'',due:''};
test('new report and command version are explicit, not inferred permissions',()=>{
  assert.equal(buildDefectCommand(null,[],draft,choices,uuid(4),0),null);
  assert.deepEqual(buildDefectCommand(null,['reported'],draft,choices,uuid(4),0),{eventId:uuid(4),expectedVersion:0,action:{kind:'reported',description:'Неисправность'}});
  assert.equal(possibleActions(defect,['deferred']).length,0);
});
test('assignment cannot reference a foreign or unlisted user',()=>{
  const value={...draft,kind:'assigned' as const,ref:uuid(9),due:''};
  assert.equal(buildDefectCommand(defect,['assigned'],value,choices,uuid(4),0),null);
  assert.equal(buildDefectCommand(defect,['assigned'],{...value,ref:uuid(1)},choices,uuid(4),0)?.expectedVersion,3);
});
test('strict Moscow time rejects invalid dates',()=>{
  assert.equal(parseMoscowDeadline('2026-02-30T12:00'),null);
  assert.equal(parseMoscowDeadline('2026-12-01T12:00'),Date.parse('2026-12-01T09:00:00Z'));
});
test('confirmation requires separate capability, applicable status and listed evidence',()=>{
  const d={...defect,status:'awaiting_confirmation' as const};
  const value={...draft,kind:'confirmed' as const,ref:uuid(2)};
  assert.equal(buildDefectCommand(defect,['confirmed'],value,choices,uuid(4),0),null);
  assert.equal(buildDefectCommand(d,[],value,choices,uuid(4),0),null);
  assert.equal(buildDefectCommand(d,['confirmed'],{...value,ref:uuid(9)},choices,uuid(4),0),null);
  assert.equal(buildDefectCommand(d,['confirmed'],value,choices,uuid(4),0)?.action.kind,'confirmed');
});
