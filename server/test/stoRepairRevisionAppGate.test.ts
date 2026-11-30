import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';

test('STO revision routes are absent in the default application', { timeout: 60000 }, async () => {
  const t = await setup();
  try {
    const station = await t.login('+79994445601','service');
    const path = '/api/sto-repair-revisions/00000000-0000-4000-8000-000000000001/station';
    assert.equal((await t.api('GET',path+'/current',undefined,station.token)).status,404);
    assert.equal((await t.api('POST',path+'/submit',{expectedVersion:0,amounts:{work:10000,parts:0,workDiscount:0,partsDiscount:0},requestKey:'gate-disabled-0001'},station.token)).status,404);
  } finally { await t.close(); }
});

test('opt-in STO routes use real application authentication and booking scope', { timeout: 60000 }, async () => {
  const t = await setup({stoRepairRevisionsEnabled:true});
  try {
    const admin = await t.login('+79990000001');
    const station = await t.login('+79994445602','service');
    const client = await t.login('+79994445603');
    const other = await t.login('+79994445604');
    const center = ok(await t.api('PUT','/api/base',{name:'Учебная СТО',address:'Учебная 1',staff:{electric:'own'}},station.token));
    ok(await t.api('POST','/api/admin/services/'+center.center.id+'/verify',{decision:'approved'},admin.token));
    const day = new Date(t.clock.now().getTime()+3*3600000).toISOString().slice(0,10);
    const booking = ok(await t.api('POST','/api/services/'+center.center.id+'/book',{need:'electric',day,arrival:'self'},client.token));
    await t.db.query("update service_bookings set status='arrived' where id=$1",[booking.id]);
    const bookingUrl = '/api/bookings/'+booking.id;
    assert.equal(ok(await t.api('GET',bookingUrl,undefined,station.token)).stoRepairRevisionsEnabled,true);
    assert.equal(ok(await t.api('GET',bookingUrl,undefined,client.token)).stoRepairRevisionsEnabled,true);
    assert.equal((await t.api('GET',bookingUrl,undefined,other.token)).status,403);
    assert.equal(ok(await t.api('GET',bookingUrl,undefined,admin.token)).stoRepairRevisionsEnabled,undefined);
    const path = '/api/sto-repair-revisions/'+booking.id;
    const current = (side:string,token?:string) => t.api('GET',path+'/'+side+'/current',undefined,token);
    assert.equal((await current('customer')).status,401);
    assert.equal((await current('customer',other.token)).status,403);
    assert.equal((await current('station',client.token)).status,403);
    assert.equal(ok(await current('station',station.token)).revision,null);
    assert.equal(ok(await current('customer',client.token)).revision,null);
    const amounts = {work:10000,parts:5000,workDiscount:1000,partsDiscount:0};
    const submit = {expectedVersion:0,amounts,requestKey:'gate-enabled-00001'};
    assert.equal((await t.api('POST',path+'/station/submit',submit,client.token)).status,403);
    const revision = ok(await t.api('POST',path+'/station/submit',submit,station.token));
    assert.equal(revision.version,1);
    assert.equal(revision.status,'sent');
    assert.equal((await t.api('POST',path+'/customer/decide',{version:1,decision:'accepted'},other.token)).status,403);
    assert.equal(ok(await t.api('POST',path+'/customer/decide',{version:1,decision:'accepted'},client.token)).status,'accepted');
    assert.equal(ok(await current('station',station.token)).revision.status,'accepted');
    assert.equal(ok(await current('customer',client.token)).revision.totals.total,14000);
    const row = await t.db.one('select status,amount from service_bookings where id=$1',[booking.id]);
    assert.deepEqual(row,{status:'arrived',amount:null});
  } finally { await t.close(); }
});
