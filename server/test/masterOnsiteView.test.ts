import test from 'node:test';
import assert from 'node:assert/strict';
import {buildOnsiteCommand,decodeOnsiteReceipt,decodeOnsiteSnapshot,moscowLocal,parseMoscowLocal,sameCommand} from '../../web/src/screens/masterOnsiteView.ts';
const id='00000000-0000-4000-8000-000000000001',next='00000000-0000-4000-8000-000000000002';
const time=(s:string)=>parseMoscowLocal('2026-11-30T'+s)!;
const row={id:'8',requestId:id,assignmentEventId:'7',phase:'diagnosis',startMs:time('10:00'),endMs:time('10:30')};
const fixture=()=>({evidence:'master_report',assignmentEventId:'7',arrivalMs:time('09:30'),canAppend:true,reports:[{...row}]});
test('Moscow input roundtrip is independent of device zone',()=>{
  assert.equal(new Date(time('10:00')).toISOString(),'2026-11-30T07:00:00.000Z');
  assert.equal(moscowLocal(time('10:00')),'2026-11-30T10:00');
  for(const s of ['2026-02-30T10:00','2026-11-30T25:00','2026-11-30T10:00Z'])
    assert.equal(parseMoscowLocal(s),null);
});
test('strict history rejects invalid scope, duplicate keys and overlaps',()=>{
  assert.equal(decodeOnsiteSnapshot(fixture())?.reports.length,1);
  assert.equal(decodeOnsiteSnapshot({...fixture(),assignmentEventId:'9'}),null);
  assert.equal(decodeOnsiteSnapshot({...fixture(),reports:[row,row]}),null);
  assert.equal(decodeOnsiteSnapshot({...fixture(),reports:[row,{...row,id:'9',requestId:next,startMs:time('10:15')}]}),null);
  assert.equal(decodeOnsiteSnapshot({...fixture(),arrivalMs:time('10:15')}),null);
});
test('command only after arrival, no overlap or future, adjacent permitted',()=>{
  const snap=decodeOnsiteSnapshot(fixture())!;
  const cmd=buildOnsiteCommand(snap,next,'repair','2026-11-30T10:30','2026-11-30T11:00',time('12:00'))!;
  assert.equal(cmd.assignmentEventId,'7');
  assert.equal(cmd.requestId,next);
  for(const [a,b] of [['09:00','09:20'],['10:15','10:45'],['11:00','13:00'],['11:00','11:00']])
    assert.equal(buildOnsiteCommand(snap,next,'repair','2026-11-30T'+a,'2026-11-30T'+b,time('12:00')),null);
  assert.equal(buildOnsiteCommand({...snap,canAppend:false},next,'repair','2026-11-30T10:30','2026-11-30T11:00',time('12:00')),null);
});
test('receipt must match exact pending command and evidence',()=>{
  const cmd=decodeOnsiteSnapshot(fixture())!.reports[0];
  const receipt={report:row,replayed:true,evidence:'master_report'};
  assert.equal(decodeOnsiteReceipt(receipt,cmd)?.id,'8');
  assert.equal(decodeOnsiteReceipt({...receipt,report:{...row,endMs:time('10:45')}},cmd),null);
  assert.equal(decodeOnsiteReceipt({...receipt,report:{...row,requestId:next}},cmd),null);
  assert.equal(sameCommand(cmd,{...cmd,phase:'repair'}),false);
});
