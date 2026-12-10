import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ServiceCenters,validBookingClock} from '../src/services/service.ts';
import {validStoClock,stoClockLabel,validStoQuestion,stoStage,tabNeighbor,requiresWriteReadback} from '../../web/src/screens/stoBookingQa20261210.ts';

test('QA24H-02-15 server and UI reject impossible booking clock values',()=>{
  for(const time of ['00:00','09:05','17:45','23:59']){
    assert.equal(validBookingClock(time),true);assert.equal(validStoClock(time),true);
  }
  for(const time of ['25:99','24:00','12:60','1:00','09:5','10:00:00',null,42]){
    assert.equal(validBookingClock(time),false);assert.equal(validStoClock(time),false);
  }
  assert.equal(stoClockLabel(null,true),'Время требует уточнения');
  assert.equal(stoClockLabel('25:99'),'Время требует уточнения');
});
test('QA24H-02-15 invalid explicit or inherited acceptance time never reaches a write',async()=>{
  for(const [input,existing] of [['25:99','10:00'],[undefined,'24:00']] as const){
    let reads=0;
    const db={one:async(sql:string)=>{
      assert.match(sql,/^select /);
      reads++;
      if(reads===1)return {id:'center'};
      if(reads===2)return {id:'booking',when_time:existing,status:'new'};
      throw Error('unexpected database call');
    }};
    const service=new ServiceCenters(db as any,null as any,null as any,null as any,()=>new Date());
    await assert.rejects(service.respond({id:'owner'} as any,'booking',{action:'accept',time:input}),
      (e:any)=>e.status===400&&e.code==='invalid_booking_time');
    assert.equal(reads,2);
  }
});
test('QA24H-02-17 question limit mirrors the API without trimming away excess text',()=>{
  assert.equal(validStoQuestion('а'.repeat(300)),true);
  assert.equal(validStoQuestion('а'.repeat(301)),false);
  assert.equal(validStoQuestion('  а  '),false);
});
test('QA24H-02-10/19 ambiguous responses require readback, not a second write',()=>{
  for(const status of [0,409,500,503])assert.equal(requiresWriteReadback(status,'error'),true);
  for(const status of [400,401,403,404])assert.equal(requiresWriteReadback(status,'error'),false);
  assert.equal(requiresWriteReadback(409,'session_changed'),false);
  assert.equal(requiresWriteReadback(409,'request_aborted'),false);
});
test('QA24H-02-13/22 tab navigation wraps and waiting for parts retains the repair stage',()=>{
  const keys=['req','repair','ready','done'];
  assert.equal(tabNeighbor(keys,'repair','ArrowRight'),'ready');
  assert.equal(tabNeighbor(keys,'req','ArrowLeft'),'done');
  assert.equal(tabNeighbor(keys,'done','ArrowRight'),'req');
  assert.equal(tabNeighbor(keys,'ready','Home'),'req');
  assert.equal(tabNeighbor(keys,'ready','End'),'done');
  assert.equal(tabNeighbor(keys,'ready','Tab'),undefined);
  assert.equal(stoStage('waiting_part'),'in_work');
  assert.equal(stoStage('diagnostics'),'diagnostics');
});
