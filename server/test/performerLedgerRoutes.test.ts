import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.ts';

test('private performer period route uses the authenticated actor and validates query parameters', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const a=await t.login('+79996663431','master');
    const b=await t.login('+79996663432','master');
    const client=await t.login('+79996663433');
    await t.db.query("insert into ledger_entries(account,performer_id,kind,amount,created_at) values ('performer',$1,'earning',111,'2026-11-29T12:00:00Z'),('performer',$2,'earning',222,'2026-11-29T12:00:00Z'),('performer',$1,'payout',-30,'2026-11-30T12:00:00Z')",[a.id,b.id]);
    const path='/api/performer/ledger/period';
    const dates='?fromDate=2026-11-29&untilDate=2026-11-30';
    const get=(query:string,token?:string)=>t.api('GET',path+query,undefined,token);
    assert.equal((await get(dates)).status,401);
    assert.equal((await get(dates,client.token)).status,403);
    const first=await get(dates,a.token);
    assert.equal(first.status,200);
    assert.equal(first.body.movements.earnings,'111');
    assert.equal(first.body.bankReceiptConfirmed,false);
    const second=await get(dates,b.token);
    assert.equal(second.status,200);
    assert.equal(second.body.movements.earnings,'222');
    const compare=await get(dates+'&referenceFromDate=2026-11-30&referenceUntilDate=2026-12-01',a.token);
    assert.equal(compare.status,200);
    assert.equal(compare.body.current.movements.earnings,'111');
    assert.equal(compare.body.reference.movements.payouts,'-30');
    assert.equal(compare.body.periodsOverlap,false);
    for(const query of ['',dates+'&performerId='+b.id,dates+'&fromDate=2026-11-28',
      dates+'&referenceFromDate=2026-11-30',dates+'&referenceFromDate=&referenceUntilDate=2026-12-01',
      '?fromDate=2026-02-30&untilDate=2026-03-02']){
      assert.equal((await get(query,a.token)).status,400,query);
    }
    const raw=await fetch(t.base+path+dates,{headers:{authorization:'Bearer '+a.token}});
    assert.equal(raw.headers.get('cache-control'),'no-store');
    await t.db.query("update users set roles=array['client']::text[] where id=$1",[a.id]);
    assert.equal((await get(dates,a.token)).status,403);
  } finally { await t.close(); }
});
