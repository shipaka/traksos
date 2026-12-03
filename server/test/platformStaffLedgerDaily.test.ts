import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {projectStaffLedgerDaily,readStaffLedgerDaily,parseStaffLedgerWindow,type StaffLedgerWindow} from '../src/services/platformStaffLedgerDaily.ts';
import {decodeStaffLedgerDaily} from '../../web/src/screens/platformStaffLedgerDailyView.ts';
const zero={entries:'0',positive:'0',negative:'0',net:'0',platformNet:'0'};
const data=(from:string,length:number)=>{
  const t=Date.parse(from+'T00:00:00Z');
  const day=(i:number)=>new Date(t+i*86400000).toISOString().slice(0,10);
  return {from,to:day(length),rows:Array.from({length},(_,i)=>({day:day(i),...zero}))};
};
test('fixed Moscow windows accept only three supported presets',()=>{
  for(const w of ['7d','30d','month'] as const)assert.equal(parseStaffLedgerWindow(w),w);
  for(const w of ['today','90d','2026-12',null,7,'7d '])assert.throws(()=>parseStaffLedgerWindow(w));
});
test('daily series includes every day including empty ones and preserves exact minor units',()=>{
  const x=data('2026-11-25',7);
  x.rows[0]={...x.rows[0],entries:'2',positive:'100000000000000001',negative:'1',net:'100000000000000000',platformNet:'100000000000000001'};
  x.rows[6]={...x.rows[6],entries:'1',positive:'0',negative:'100000000000000000',net:'-100000000000000000',platformNet:'-100000000000000000'};
  const r=projectStaffLedgerDaily(x,'7d');
  assert.equal(r.totals.net,'0');
  assert.equal(r.totals.platformNet,'1');
  assert.equal(r.totals.daysWithEntries,2);
  assert.equal(r.totals.entries,'3');
  assert.deepEqual(decodeStaffLedgerDaily(r,'7d'),r);
});
test('calendar periods support leap February and year transitions, not partial months',()=>{
  for(const [from,n,w] of [['2024-02-01',29,'month'],['2026-02-01',28,'month'],['2026-12-01',31,'month'],['2026-12-10',30,'30d']] as const){
    const r=projectStaffLedgerDaily(data(from,n),w);
    assert.equal(r.rows.length,n);
    assert.equal(r.coverage,'external_unverified');
    assert.equal(r.totals.daysWithEntries,0);
    assert.deepEqual(decodeStaffLedgerDaily(r,w),r);
  }
  assert.throws(()=>projectStaffLedgerDaily(data('2026-12-02',30),'month'));
  assert.throws(()=>projectStaffLedgerDaily(data('2026-12-01',7),'30d'));
});
test('server rejects missing or reordered days, private fields and impossible sums',()=>{
  const x=data('2026-11-25',7);
  assert.throws(()=>projectStaffLedgerDaily({...x,rows:x.rows.slice(1)},'7d'));
  assert.throws(()=>projectStaffLedgerDaily({...x,rows:[...x.rows].reverse()},'7d'));
  for(const row of [{...x.rows[0],orderId:'private'},{...x.rows[0],positive:'1',net:'1'},{...x.rows[0],platformNet:'1'},
    {...x.rows[0],entries:'1',negative:'1',net:'0'},{...x.rows[0],entries:'-1'}])
    assert.throws(()=>projectStaffLedgerDaily({...x,rows:[row,...x.rows.slice(1)]},'7d'));
});
test('decoder rejects wrong scope, coverage, totals and missing dates',()=>{
  const r=projectStaffLedgerDaily(data('2026-11-25',7),'7d');
  for(const v of [{...r,timezone:'UTC'},{...r,coverage:'verified'},{...r,role:'analyst'},
    {...r,totals:{...r.totals,daysWithEntries:1}},{...r,totals:{...r.totals,entries:'1'}},
    {...r,rows:r.rows.slice(1)},{...r,rows:[r.rows[0],...r.rows.slice(0,6)]}])
    assert.throws(()=>decodeStaffLedgerDaily(v,'7d'));
  assert.throws(()=>decodeStaffLedgerDaily(r,'30d'));
});
test('read uses a single bounded statement with Moscow clock and half-open range',async()=>{
  let calls=0;
  const q:Queryable={
    async query(){throw Error('unexpected additional statement');},
    async one<T>(sql:string,params?:unknown[]){
      calls++;
      for(const token of ['statement_timestamp()','Europe/Moscow','generate_series','l.created_at >=','l.created_at <','ledger_entries'])assert.ok(sql.includes(token));
      assert.deepEqual(params,['7d']);
      return data('2026-11-25',7) as T;
    }
  };
  assert.equal((await readStaffLedgerDaily(q,'7d')).rows.length,7);
  assert.equal(calls,1);
});
