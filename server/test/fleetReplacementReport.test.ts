import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { FleetReplacementReport } from '../src/services/fleetReplacementReport.ts';
import { Router, HttpError, type AuthUser } from '../src/http/router.ts';
import { registerFleetReplacementRoutes, FLEET_REPLACEMENT_REPORT_PATH } from '../src/http/fleetReplacementRoutes.ts';
import type { FleetCostSource } from '../src/services/fleetCostReport.ts';

const actor = (id: string): AuthUser => ({ id, phone:'synthetic', name:null, roles:['client'], status:'active', owner_id:null });
const r = (low: number) => ({ low, high: low });
const costs = { maintenance:r(100), operation:r(100), downtime:r(0), other:r(0), residualSale:r(50) };
const scenario = { currency:'RUB', horizonMonths:12, keep:costs,
  replace:{ ...costs, purchase:r(500), immediateSale:r(100) } };
const periods = [{from:'2026-10-01',toExclusive:'2026-10-08'}, {from:'2026-11-01',toExclusive:'2026-11-08'}];
const clock = () => Date.parse('2026-11-30T12:00:00Z');
const status = (n: number) => (e: unknown) => e instanceof HttpError && e.status === n;

test('forecast and observed ledger history stay separate; empty history is not zero', {timeout:60000}, async () => {
  const t = await setup();
  try {
    const a = await t.login('+79996541021'), b = await t.login('+79996541022');
    const vehicleId = ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id as string;
    let calls = 0;
    const source: FleetCostSource = async (q,c) => {
      calls++;
      assert.equal(c.payerId,a.id);
      assert.deepEqual(c.vehicleIds,[vehicleId]);
      assert.equal((await q.one<{transaction_read_only:string}>('show transaction_read_only'))?.transaction_read_only,'on');
      return {coverage:[{actual:'partial',outstanding:'unavailable'},{actual:'partial',outstanding:'unavailable'}],
        evidence:[{source:'ledger_entries',operationId:'fixture',payerId:a.id,vehicleId,
          category:'order_payment',date:'2026-10-02',kind:'actual',amountKopecks:'900'}]};
    };
    const service = new FleetReplacementReport(t.db,source,clock);
    const input = {vehicleId,periods,scenario};
    const result = await service.read(actor(a.id),input);
    assert.deepEqual(result.forecast.keep.netCost,r(150));
    assert.equal(result.forecast.historical,null);
    assert.equal(result.history.bankVerified,false);
    assert.equal(result.history.fullCostVerified,false);
    assert.equal(result.history.periods[0].observedKopecks,'900');
    assert.equal(result.history.periods[1].observedKopecks,null);
    assert.ok(!JSON.stringify(result).includes('fixture'));
    await assert.rejects(service.read(actor(b.id),input),status(403));
    await assert.rejects(service.read({...actor(a.id),roles:['client','driver']},input),status(403));
    await assert.rejects(service.read(actor(a.id),{...input,scenario:{...scenario,historical:null}}),status(400));
    await assert.rejects(service.read(actor(a.id),{...input,periods:[periods[0],{from:'2026-12-01',toExclusive:'2026-12-08'}]}),status(400));
    await t.db.query('update users set delete_requested_at=now() where id=$1',[a.id]);
    await assert.rejects(service.read(actor(a.id),input),status(403));
    assert.equal(calls,1);
  } finally { await t.close(); }
});

test('default-off API and empty actual order ledger evidence', {timeout:60000}, async () => {
  const t = await setup();
  try {
    const a = await t.login('+79996541023');
    const vehicleId = ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id as string;
    const router = new Router();
    assert.equal(registerFleetReplacementRoutes(router,t.db),false);
    assert.equal(router.match('POST',FLEET_REPLACEMENT_REPORT_PATH),null);
    assert.equal(registerFleetReplacementRoutes(router,t.db,{enabled:true}),true);
    assert.ok(router.match('POST',FLEET_REPLACEMENT_REPORT_PATH));
    const result = await new FleetReplacementReport(t.db,undefined,clock).read(actor(a.id),{vehicleId,periods,scenario});
    assert.deepEqual(result.history.periods.map(p=>p.observedKopecks),[null,null]);
  } finally { await t.close(); }
});
