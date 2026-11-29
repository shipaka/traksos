import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { StoRepairRevisions } from '../src/services/stoRepairRevisions.ts';
import type { AuthUser } from '../src/http/router.ts';

test('submitted repair revisions retain history, serialize decisions and reject unrelated actors', async () => {
  const t = await setup();
  try {
    const admin = await t.login('+79990000001');
    const station = await t.login('+79995556677','service');
    const other = await t.login('+79995556678','service');
    const client = await t.login('+79991112233');
    const outsider = await t.login('+79991112234');
    const c = ok(await t.api('PUT','/api/base',{name:'Учебная СТО',address:'Учебная улица 1',staff:{electric:'own'}},station.token));
    ok(await t.api('PUT','/api/base',{name:'Другая СТО',address:'Учебная улица 2'},other.token));
    ok(await t.api('POST','/api/admin/services/'+c.center.id+'/verify',{decision:'approved'},admin.token));
    const day = new Date(t.clock.now().getTime()+3*3600000).toISOString().slice(0,10);
    const booking = ok(await t.api('POST','/api/services/'+c.center.id+'/book',{need:'electric',day,arrival:'self'},client.token));
    await t.db.query("update service_bookings set status='diagnostics' where id=$1",[booking.id]);
    const user = (id:string,role:string): AuthUser => ({id,roles:[role],phone:'',name:null,status:'active',owner_id:null});
    const s = user(station.id,'service'), u = user(client.id,'client');
    const service = new StoRepairRevisions(t.db);
    const amounts = {work:1500000,parts:3000000,workDiscount:0,partsDiscount:0};
    await assert.rejects(service.submit(user(other.id,'service'),booking.id,0,amounts),{status:403});
    await assert.rejects(service.history(user(outsider.id,'client'),booking.id,'customer'),{status:403});
    const first = await service.submit(s,booking.id,0,amounts);
    assert.equal(first.version,1);
    const concurrent = await Promise.allSettled([service.submit(s,booking.id,1,amounts),service.submit(s,booking.id,1,amounts)]);
    assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);
    assert.equal(concurrent.filter(x=>x.status==='rejected').length,1);
    await assert.rejects(service.decide(u,booking.id,1,'accepted'),{status:409});
    await service.decide(u,booking.id,2,'accepted');
    await service.submit(s,booking.id,2,{...amounts,work:1700000});
    await service.decide(s,booking.id,3,'withdrawn');
    const history = await service.history(u,booking.id,'customer');
    assert.deepEqual(history.items.map(x=>[x.version,x.status]),[[3,'withdrawn'],[2,'accepted'],[1,'superseded']]);
    assert.equal(history.items[1].amounts.work,1500000);
    assert.equal(history.items[0].amounts.work,1700000);
    await t.db.query("update users set roles=array_remove(roles,'service') where id=$1",[station.id]);
    await assert.rejects(service.history(s,booking.id,'station'),{status:403});
    await t.db.query("update service_bookings set status='closed' where id=$1",[booking.id]);
    await assert.rejects(service.decide(u,booking.id,3,'accepted'),{status:409});
    const stored = await t.db.one<{amount:number|null}>('select amount from service_bookings where id=$1',[booking.id]);
    assert.equal(stored?.amount,null);
  } finally { await t.close(); }
});
