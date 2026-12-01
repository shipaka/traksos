import test from 'node:test';
import assert from 'node:assert/strict';
import {projectComponentMaintenanceCalendar,type CalendarComponentItem,type VehicleComponentPlan} from '../src/domain/componentMaintenanceCalendar.ts';
import {componentMaintenanceCalendar} from '../src/services/componentMaintenanceCalendar.ts';
import {decodeComponentCalendar} from '../../web/src/screens/componentMaintenanceCalendarView.ts';
import type {Db} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now=Date.parse('2026-12-01T10:00:00Z'),due=Date.parse('2026-12-02T22:00:00Z');
const axis={status:'not_configured' as const,remaining:null};
const item:CalendarComponentItem={componentId:id(3),installationEventId:id(4),policyRevisionId:id(5),label:'Шина',
  dueAtMs:due,time:{status:'upcoming',remaining:due-now},km:axis,status:'upcoming'};
const plan=(items:CalendarComponentItem[]):VehicleComponentPlan=>({organizationId:id(1),vehicleId:id(2),vehicleLabel:'Тягач 1',asOfMs:now,items});
const project=(items:CalendarComponentItem[])=>projectComponentMaintenanceCalendar({organizationId:id(1),from:'2026-12-01',to:'2026-12-07',asOfMs:now,plans:[plan(items)]});
test('date is Moscow civil date and same row is never duplicated into attention',()=>{
  const r=project([item]);assert.equal(r.dated[0].day,'2026-12-03');assert.equal(r.attention.length,0);
  assert.equal(decodeComponentCalendar({status:'available',report:r},r.from,r.to)?.status,'available');
});
test('mileage-only and unknown entries stay undated, outside-window overdue remains visible',()=>{
  const km:CalendarComponentItem={...item,componentId:id(6),dueAtMs:null,time:axis,km:{status:'due',remaining:0},status:'due'};
  const unknown:CalendarComponentItem={...km,componentId:id(7),policyRevisionId:null,km:axis,status:'unknown'};
  const old=now-86400000*2;
  const past:CalendarComponentItem={...item,componentId:id(8),dueAtMs:old,time:{status:'overdue',remaining:old-now},status:'overdue'};
  const r=project([km,unknown,past]);
  assert.equal(r.dated.length,0);assert.equal(r.attention.length,3);
  assert.equal(r.attention.find(c=>c.componentId===id(6))?.day,null);
  assert.equal(r.attention[0].status,'overdue');
});
test('wrong report scope, duplicate physical instance, and invalid evidence fail closed',()=>{
  assert.throws(()=>project([item,item]),/invalid_component_calendar_item/);
  assert.throws(()=>project([{...item,time:{status:'due',remaining:0}}]),/inconsistent_component_calendar_item/);
  assert.throws(()=>projectComponentMaintenanceCalendar({organizationId:id(9),from:'2026-12-01',to:'2026-12-07',asOfMs:now,plans:[plan([item])]}),/invalid_component_calendar_plan/);
});
test('decoder rejects duplicate rows, stale period and invented date',()=>{
  const r=project([item]);
  for(const report of [{...r,attention:r.dated},{...r,to:'2026-12-08'},{...r,dated:[{...r.dated[0],day:'2026-12-02'}]}])
    assert.equal(decodeComponentCalendar({status:'available',report},r.from,r.to),null);
});
test('disabled source or driver yields no component calendar',async()=>{
  const actor:AuthUser={id:id(9),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
  const db={driver:'pg'} as Db;
  assert.equal(await componentMaintenanceCalendar(db,actor,'2026-12-01','2026-12-07'),undefined);
  const source={readAuthorized:async()=>{throw new Error('must not read');},verifyCurrent:async()=>false};
  assert.equal(await componentMaintenanceCalendar(db,{...actor,roles:['driver']},'2026-12-01','2026-12-07',source),undefined);
});
