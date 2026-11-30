import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';

const route='/api/performer/expenses';
test('performer expense feature is absent by default without affecting existing ledger', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664521','master');
    assert.equal((await t.api('GET',route+'/capability',undefined,a.token)).status,404);
    assert.equal((await t.api('GET',route,undefined,a.token)).status,404);
    assert.equal((await t.api('GET','/api/performer/ledger',undefined,a.token)).status,200);
  }finally{await t.close();}
});

test('explicit expense opt-in exposes only authenticated performer data and never modifies ledger', {timeout:60000},async()=>{
  const t=await setup({performerExpensesEnabled:true});
  try{
    const a=await t.login('+79996664522','master');
    const b=await t.login('+79996664523','master');
    const c=await t.login('+79996664524');
    assert.equal((await t.api('GET',route+'/capability')).status,401);
    assert.equal((await t.api('GET',route+'/capability',undefined,c.token)).status,403);
    const cap=await t.api('GET',route+'/capability',undefined,a.token);
    assert.equal(cap.status,200);assert.deepEqual(cap.body,{enabled:true,version:1});
    assert.equal((await t.api('GET',route+'/capability?performerId='+b.id,undefined,a.token)).status,400);
    const dates=(await t.db.one<{today:string;tomorrow:string}>(`select
      (now() at time zone 'Europe/Moscow')::date::text as today,
      ((now() at time zone 'Europe/Moscow')::date+1)::text as tomorrow`))!;
    const p='?fromDate='+dates.today+'&untilDate='+dates.tomorrow;
    const input={requestId:randomUUID(),spentOn:dates.today,category:'fuel',amountMinor:1250};
    const created=await t.api('POST',route,input,a.token);
    assert.equal(created.status,200);
    assert.equal(created.body.amountMinor,1250);
    const repeated=await t.api('POST',route,input,a.token);
    assert.equal(repeated.status,200);assert.equal(repeated.body.id,created.body.id);
    const own=await t.api('GET',route+p,undefined,a.token);
    assert.equal(own.status,200);assert.equal(own.body.items.length,1);
    const other=await t.api('GET',route+p,undefined,b.token);
    assert.equal(other.status,200);assert.deepEqual(other.body.items,[]);
    const aggregate=await t.api('GET',route+'/period'+p,undefined,a.token);
    assert.equal(aggregate.status,200);assert.equal(aggregate.body.totalMinor,'1250');
    assert.equal((await t.api('POST',route+'/'+created.body.id+'/void',{},b.token)).status,403);
    await t.db.query("update users set status='blocked' where id=$1",[a.id]);
    assert.equal((await t.api('GET',route+'/capability',undefined,a.token)).status,403);
    assert.equal((await t.api('GET',route+p,undefined,a.token)).status,403);
    assert.equal((await t.db.one<{n:string}>("select count(*)::text as n from ledger_entries where performer_id=$1",[a.id]))!.n,'0');
  }finally{await t.close();}
});
