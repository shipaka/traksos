import test from 'node:test';
import assert from 'node:assert/strict';
import {validWholeExtra,tariffHint,performerKindLabel,scheduleTimeOptions,adjustScheduleStart,adjustScheduleEnd,hasWorkingDay,carRemovalPrompt} from '../../web/src/screens/performerProfilePresentation20261209.ts';
test('do not silently transform a malformed percentage',()=>{
 for(const v of ['2,5','-10','2.5','101','1e2',' 1'])assert.equal(validWholeExtra(v,0,100),false);
 for(const v of ['0','100',25])assert.equal(validWholeExtra(v,0,100),true);
});
test('pricing hint requires actual numeric tier and ECU role label',()=>{
 assert.equal(tariffHint({tiers:{}},'eco'),null);
 assert.equal(tariffHint({tiers:{eco:{callOut:1}}},'eco'),null);
 assert.deepEqual(tariffHint({tiers:{eco:{callOut:1500,hour:2000}}},'eco'),{callOut:1500,hour:2000});
 assert.match(performerKindLabel('ecu'),/ЭБУ/);
});
test('existing minute values are retained and end is strictly later',()=>{
 assert.ok(scheduleTimeOptions('09:15').includes('09:15'));
 assert.ok(!scheduleTimeOptions('23:59',undefined,false,true).includes('23:59'));
 assert.ok(scheduleTimeOptions('23:59','23:30',true).includes('23:59'));
 assert.deepEqual(adjustScheduleStart({from:'09:15',to:'18:00',phoneTo:'20:00'},'22:00'),{from:'22:00',to:'22:30',phoneTo:'22:30'});
 assert.equal(adjustScheduleEnd({from:'09:00',to:'18:00',phoneTo:'20:00'},'21:00').phoneTo,'21:00');
 assert.equal(hasWorkingDay({mon:false,unexpected:true}),false);assert.equal(hasWorkingDay({sun:true}),true);
});
test('removing current vehicle explicitly names replacement',()=>{
 const a={brand:'MAN',plate:'A123'},b={brand:'Volvo',plate:'B456'};
 assert.match(carRemovalPrompt(a,'A123',b),/MAN.*A123.*Volvo.*B456/);
 assert.doesNotMatch(carRemovalPrompt(a,'B456',b),/Volvo/);
});
