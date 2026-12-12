import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ServiceCenters,validBookingClock} from '../src/services/service.ts';
import {stoBookingClock,stoReplyClock,validStoClock,validStoQuestion} from '../../web/src/screens/stoBookingReply20261212.ts';

test('QA24H-02-15 checks real minute and hour limits; generic and confirmed-only display never expose invalid legacy times',()=>{
  for(const t of ['00:00','09:05','23:59']){assert.ok(validBookingClock(t));assert.ok(validStoClock(t));}
  for(const t of ['25:99','24:00','21:60','2:00','02:0','02:00:00',null,42]){
    assert.equal(validBookingClock(t),false);assert.equal(validStoClock(t),false);
  }
  assert.equal(stoBookingClock('25:99'),' · Время требует уточнения');
  assert.equal(stoReplyClock({acceptTimeInvalid:true,whenTime:'10:00'},true),' · Время требует уточнения');
  assert.equal(stoReplyClock({whenTime:'10:00'},true),'');
  assert.equal(stoReplyClock({acceptTime:'00:00'},true),' к 00:00');
});
test('QA24H-02-15 rejects invalid acceptance and invalid inherited time before update or notification',async()=>{
  for(const [input,existing] of [['25:99','10:00'],[undefined,'24:00']] as const){
    let reads=0;
    const db={one:async(sql:string)=>{
      assert.match(sql,/^select /);
      if(++reads===1)return {id:'center'};
      if(reads===2)return {id:'booking',when_time:existing,status:'new'};
      throw Error('unexpected database call');
    }};
    const service=new ServiceCenters(db as any,null as any,null as any,null as any,()=>new Date());
    await assert.rejects(service.respond({id:'owner'} as any,'booking',{action:'accept',time:input}),
      (e:any)=>e.status===400&&e.code==='invalid_booking_time');
    assert.equal(reads,2);
  }
});
test('QA24H-02-17 matches the existing API limit and rejects blank questions',()=>{
  assert.ok(validStoQuestion('а'.repeat(300)));
  assert.equal(validStoQuestion('а'.repeat(301)),false);
  assert.equal(validStoQuestion('   '),false);
});
