import test from 'node:test';
import assert from 'node:assert/strict';
import {agentMonthBounds} from '../src/domain/agentMonthBounds.ts';
import {validAgentMonth,validCommissionRate,noticeMatches,notificationReceipt} from '../../web/src/screens/adminNoticeAgentQa20261210.ts';
import {setup,ok} from './helpers.ts';

test('agent report uses explicit Moscow calendar boundaries and rejects nonexisting months',()=>{
 assert.deepEqual(agentMonthBounds('2026-10'),{from:'2026-10-01T00:00:00+03:00',to:'2026-11-01T00:00:00+03:00'});
 assert.equal(agentMonthBounds('2026-12')?.to,'2027-01-01T00:00:00+03:00');
 for(const p of ['2026-00','2026-13','2026-1','0000-01','9999-12','2026-10 ']){
   assert.equal(agentMonthBounds(p),null);assert.equal(validAgentMonth(p),false);
 }
 assert.equal(validAgentMonth('2026-10'),true);
});
test('commission input supports two decimals, not silent rounding',()=>{
 for(const s of ['0','3.25','5.00'])assert.equal(validCommissionRate(s),true);
 for(const s of ['','5.01','3.251','-1','1e0'])assert.equal(validCommissionRate(s),false);
});
test('uncertain writes require exact notice identity, payload and durable notification receipt',()=>{
 const p={audience:'master',service:null,title:'Test',body:'Body',startsAt:'2026-12-10T09:00:00.000Z',endsAt:'2026-12-11T09:00:00.000Z',published:false};
 const row={...p,id:'a',starts_at:p.startsAt,ends_at:p.endsAt,notified_at:null,notified_count:0};
 assert.equal(noticeMatches(row,'a',p),true);
 assert.equal(noticeMatches(row,'b',p),false);
 assert.equal(noticeMatches({...row,title:'Other'},'a',p),false);
 assert.equal(notificationReceipt(row,'a'),false);
 assert.equal(notificationReceipt({...row,notified_at:p.startsAt,notified_count:3},'a'),true);
});
test('admin draft edit, creation replay and current notices outside archive cap', {timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001');
  const now=t.clock.now().getTime();
  const p={audience:'master',service:null,title:'Учебный черновик',body:'Только для проверки',startsAt:new Date(now-60000).toISOString(),endsAt:new Date(now+3600000).toISOString(),published:false,requestId:'887d123e-b008-4bbf-9f4f-37a2453c0201'};
  const created=ok(await t.api('POST','/api/admin/announcements',p,admin.token));
  assert.equal(created.id,p.requestId);
  assert.equal((await t.api('POST','/api/admin/announcements',p,admin.token)).status,400);
  const {requestId,published,...draft}=p;
  const edited=ok(await t.api('PUT','/api/admin/announcements/'+created.id+'/draft',{...draft,title:'Исправленный черновик'},admin.token));
  assert.equal(edited.title,'Исправленный черновик');assert.equal(edited.published,false);
  const read=ok(await t.api('GET','/api/admin/announcements/'+created.id,undefined,admin.token));
  assert.equal(read.title,edited.title);
  ok(await t.api('PUT','/api/admin/announcements/'+created.id+'/status',{published:true},admin.token));
  assert.equal((await t.api('PUT','/api/admin/announcements/'+created.id+'/draft',draft,admin.token)).status,400);
  await t.db.query(`insert into worker_announcements(audience,title,body,starts_at,ends_at,published,created_by,created_at)
     select 'master','Draft '||g,'Synthetic archive', $1,$2,false,$3,now()+interval '1 day' from generate_series(1,101) g`,[p.startsAt,p.endsAt,admin.id]);
  const history=ok(await t.api('GET','/api/admin/announcements',undefined,admin.token));
  assert.ok(history.some((r:any)=>r.id===created.id));
  assert.equal((await t.api('GET','/api/admin/agent-report?period=2026-13',undefined,admin.token)).status,400);
 }finally{await t.close();}
});
