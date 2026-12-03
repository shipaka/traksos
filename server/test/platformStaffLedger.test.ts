import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {projectStaffLedger,readStaffLedger,staffLedgerAccounts,staffLedgerKinds} from '../src/services/platformStaffLedger.ts';
import {decodeStaffLedger,ledgerRub} from '../../web/src/screens/platformStaffLedgerView.ts';
const period={from:'2026-11-01',to:'2026-12-01'};
const client={account:'client',kind:'payment',entries:'2',positive:'0',negative:'100000000000000001',net:'-100000000000000001'};
const platform={account:'platform',kind:'fee',entries:'1',positive:'100000000000000000',negative:'0',net:'100000000000000000'};
const other={account:'other',kind:'other',entries:'1',positive:'1',negative:'0',net:'1'};
const project=(rows:unknown)=>projectStaffLedger({...period,rows});
test('accountant projection preserves exact signed amounts and classifies other once',()=>{
  const report=project([other,platform,client]);
  assert.deepEqual(report.rows,[client,platform,other]);
  assert.deepEqual(report.totals,{entries:'4',positive:'100000000000000001',negative:'100000000000000001',net:'0',otherEntries:'1'});
  assert.deepEqual(decodeStaffLedger(report),report);
});
test('empty source produces exact zero counts not simulated records',()=>{
  const report=project([]);
  assert.deepEqual(report.totals,{entries:'0',positive:'0',negative:'0',net:'0',otherEntries:'0'});
  assert.deepEqual(decodeStaffLedger(report).rows,[]);
});
test('ledger projection rejects invalid fields and duplicate or unclassified groups',()=>{
  for(const rows of [[client,client],[{...client,entries:'0'}],[{...client,negative:'-1'}],[{...client,net:'0'}],
    [{...client,kind:'private'}],[{...client,account:'private'}],[{...client,note:'secret'}],[{...client,entries:2}]])
    assert.throws(()=>project(rows));
  assert.throws(()=>projectStaffLedger({from:'2026-11-01',to:'2026-11-30',rows:[]}));
});
test('decoder refuses mismatched totals, role, period and extra fields',()=>{
  const report=project([client,platform,other]);
  for(const value of [{...report,role:'analyst'},{...report,unit:'rubles'},{...report,source:'bank'},
    {...report,period:{from:'2026-11-01',to:'2026-12-02'}},
    {...report,totals:{...report.totals,otherEntries:'2'}},
    {...report,totals:{...report.totals,net:'1'}},
    {...report,rows:[client,client,other]},{...report,rows:[{...client,orderId:'secret'},platform,other]}])
    assert.throws(()=>decodeStaffLedger(value));
});
test('money formatting does not lose a single kopeck or negative sign',()=>{
  assert.equal(ledgerRub('-1'),'−0,01 ₽');
  assert.equal(ledgerRub('100000000000000001').replace(/\s/g,''),'1000000000000000,01₽');
});
test('ledger read executes one fixed-period query with finite categories',async()=>{
  let called=0;
  const q:Queryable={
    async query(){throw Error('unexpected second statement');},
    async one<T>(sql:string,params?:unknown[]){
      called++;assert.ok(sql.includes('statement_timestamp()'));
      assert.ok(sql.includes('from ledger_entries'));
      assert.ok(sql.includes("interval '1 month'"));
      assert.deepEqual(params,[staffLedgerAccounts.filter(x=>x!=='other'),staffLedgerKinds.filter(x=>x!=='other')]);
      return {...period,rows:[client]} as T;
    }
  };
  assert.equal((await readStaffLedger(q)).totals.net,client.net);
  assert.equal(called,1);
});
