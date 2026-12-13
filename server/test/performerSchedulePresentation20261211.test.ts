import test from 'node:test';
import assert from 'node:assert/strict';
import {performerKindLabel,scheduleTimeOptions,adjustScheduleStart,adjustScheduleEnd,hasWorkingDay,carRemovalPrompt} from '../../web/src/screens/performerSchedulePresentation20261211.ts';
test('ECU, tow and field worker have distinct profile labels',()=>{
 assert.match(performerKindLabel('ecu'),/ЭБУ/);
 assert.equal(performerKindLabel('tow'),'эвакуатор');
 assert.equal(performerKindLabel('master'),'мастер');
});
test('existing minute values and same-day end are preserved',()=>{
 assert.ok(scheduleTimeOptions('09:15').includes('09:15'));
 assert.ok(!scheduleTimeOptions('23:59',undefined,false,true).includes('23:59'));
 assert.ok(!scheduleTimeOptions('09:00',undefined,false,true).includes('23:30'));
 assert.ok(scheduleTimeOptions('23:30',undefined,false,true).includes('23:30'));
 assert.ok(scheduleTimeOptions('09:15',undefined,false,true).includes('09:15'));
 assert.ok(scheduleTimeOptions('23:59','23:30',true).includes('23:59'));
 assert.ok(!scheduleTimeOptions('09:15','09:15',true).includes('09:15'));
 assert.deepEqual(adjustScheduleStart({from:'09:15',to:'18:00',phoneTo:'20:00'},'22:00'),{from:'22:00',to:'22:30',phoneTo:'22:30'});
 assert.equal(adjustScheduleEnd({from:'09:00',to:'18:00',phoneTo:'20:00'},'21:00').phoneTo,'21:00');
});
test('enabled schedule must have a recognized workday',()=>{
 assert.equal(hasWorkingDay({mon:false,unexpected:true}),false);
 assert.equal(hasWorkingDay({sun:true}),true);
});
test('removing current vehicle explicitly names replacement',()=>{
 const a={brand:'MAN',plate:'A123'},b={brand:'Volvo',plate:'B456'};
 assert.match(carRemovalPrompt(a,'A123',b),/MAN.*A123.*Volvo.*B456/);
 assert.doesNotMatch(carRemovalPrompt(a,'B456',b),/Volvo/);
});
