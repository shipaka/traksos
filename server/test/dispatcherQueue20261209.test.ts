import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {queueAddress,queuePerformer,currentStageAt,compareQueue,activeWindow,unresolvedWindow,DEMAND_PATH,snapshotTime,type QueueOrder} from '../../web/src/screens/dispatcherQueue20261209.ts';
const now=Date.parse('2026-12-09T12:00:00Z');
const base:QueueOrder={id:'a',number:1,service:'tow',status:'searching',is_sos:false,created_at:'2026-12-09T08:00:00Z',events:[]};
test('SOS first even when an ordinary order is overdue; separate verified stage age',()=>{
  const ordinary={...base,dispatch_started_at:'2026-12-09T11:30:00Z'};
  const sos={...base,id:'s',is_sos:true,dispatch_started_at:'2026-12-09T11:59:00Z'};
  assert.equal([ordinary,sos].sort((a,b)=>compareQueue(a,b,now))[0].id,'s');
  assert.equal(currentStageAt(sos),sos.dispatch_started_at);
  assert.equal(currentStageAt(base),null);
  assert.equal(currentStageAt({...base,status:'working',events:[{type:'message',at:sos.dispatch_started_at}]}),null);
});
test('blank address fallback, authoritative assignment, explicit Moscow time',()=>{
  assert.equal(queueAddress('  ',' СПб '),'СПб');
  assert.equal(queueAddress(null,' '),'Адрес уточняется');
  assert.equal(queuePerformer({...base,performer_name:' ',performer_assigned:true}),'Исполнитель назначен, имя не указано');
  assert.equal(queuePerformer({...base,performer_assigned:false}),'Исполнитель не назначен');
  assert.equal(queuePerformer(base),'Назначение не подтверждено');
  assert.match(snapshotTime(now),/15:00:00 МСК$/);
  assert.equal(DEMAND_PATH,'/api/admin/demand?days=7&wait=10');
});
test('limited or legacy windows cannot be shown as complete',()=>{
  assert.equal(activeWindow([{...base,active_total:137}]),137);
  assert.equal(activeWindow([base]),null);
  assert.equal(unresolvedWindow({incidents:[]}).complete,false);
  assert.equal(unresolvedWindow({incidents:[],unresolvedNoPerformer:{total:9,items:[]}}).complete,false);
  assert.deepEqual(unresolvedWindow({incidents:[],unresolvedNoPerformer:{total:0,items:[]}}),{total:0,items:[],complete:true});
});
test('admin HTTP/PG: independent unresolved preview survives over 250 unrelated incidents',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const client=await t.login('+79996663401');
    const fixtureNow=t.clock.now();
    await t.db.query("insert into orders(client_id,created_by,service,status,created_at) select $1,$1,'electric','searching',$2::timestamptz-interval '2 hours' from generate_series(1,251)",[client.id,fixtureNow]);
    const wanted=await t.db.query<{id:string}>("insert into orders(client_id,created_by,service,status,created_at) select $1,$1,'electric','no_performer',$2::timestamptz-interval '1 hour' from generate_series(1,7) returning id",[client.id,fixtureNow]);
    await t.db.query("insert into order_ops_reviews(order_id,state,note,reviewed_by) values($1,'resolved','fixture',$2)",[wanted[0].id,admin.id]);
    const result=ok(await t.api('GET',DEMAND_PATH,undefined,admin.token));
    assert.equal(result.waitMinutes,10);
    assert.equal(result.incidents.length,250);
    assert.ok(result.incidents.every((r:any)=>r.status==='searching'),'ordinary incidents must occupy the capped list, not the independent preview');
    assert.equal(result.unresolvedNoPerformer.total,6);
    assert.equal(result.unresolvedNoPerformer.items.length,5);
    assert.ok(result.unresolvedNoPerformer.items.every((r:any)=>r.id!==wanted[0].id&&r.status==='no_performer'));
    assert.equal((await t.api('GET',DEMAND_PATH,undefined,client.token)).status,403);
  }finally{await t.close();}
});

test('admin HTTP/PG: the real departure survives five newer notes, no timestamp is invented',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const client=await t.login('+79996663403');
    const times={stage:'2026-12-09T10:00:00.000Z',event:'2026-12-09T10:02:00.000Z',notes:'2026-12-09T10:12:00.000Z'};
    const seed=async(stage:string|null,event:string|null)=>{
      const [row]=await t.db.query<{id:string}>(`insert into orders(client_id,created_by,service,status,created_at,en_route_at)
        values($1,$1,'electric','en_route','2026-12-09T09:00:00Z',$2) returning id`,[client.id,stage]);
      if(event)await t.db.query("insert into order_events(order_id,type,created_at) values($1,'depart',$2)",[row.id,event]);
      await t.db.query(`insert into order_events(order_id,type,created_at)
        select $1,'note',$2::timestamptz+g*interval '1 second' from generate_series(1,5) g`,[row.id,times.notes]);
      return row.id;
    };
    const exact=await seed(times.stage,times.event),historic=await seed(null,times.event),unknown=await seed(null,null);
    for(const url of ['/api/admin/live','/api/admin/live/search?view=all']){
      const rows=ok(await t.api('GET',url,undefined,admin.token));
      const row=(id:string)=>{const item=rows.find((x:QueueOrder)=>x.id===id);assert.ok(item);assert.equal(item.events.length,5);assert.ok(item.events.every((e:{type:string})=>e.type==='note'));return item;};
      assert.equal(currentStageAt(row(exact)),times.stage);
      assert.equal(currentStageAt(row(historic)),times.event);
      assert.equal(currentStageAt(row(unknown)),null);
      assert.equal((await t.api('GET',url,undefined,client.token)).status,403);
    }
    assert.equal(currentStageAt({...base,status:'en_route',en_route_at:'invalid',events:[{type:'depart',at:times.event}]}),times.event);
  }finally{await t.close();}
});
