import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import {AdminAccessService} from '../src/services/adminAccess.ts';

test('admin report list keeps its cap, full number uses one exact parameterized lookup',async()=>{
  const number=(n:number)=>'50d604cb-62a8-4528-9d8c-'+String(n).padStart(12,'0');
  const data=Array.from({length:101},(_,index)=>({id:number(index+1)})).reverse();
  const calls:{sql:string;params:unknown[]}[]=[];
  const db={query:async(sql:string,params:unknown[]=[])=>{
    calls.push({sql,params});
    return params.length?data.filter(row=>row.id===params[0]):data.slice(0,100);
  }} as unknown as Db;
  const reports=new AdminAccessService(db);
  const old=number(1),unknown=number(102);
  const recent=await reports.listReports();
  assert.equal(recent.length,100);
  assert.ok(!recent.some(row=>row.id===old));
  assert.deepEqual(await reports.listReports(old),[{id:old}]);
  assert.deepEqual(await reports.listReports(unknown),[]);
  assert.match(calls[0].sql,/order by .*limit 100/);
  assert.deepEqual(calls[0].params,[]);
  for(const [index,id] of [[1,old],[2,unknown]] as const){
    assert.match(calls[index].sql,/where r\.id=\$1$/);
    assert.ok(!calls[index].sql.includes(id));
    assert.deepEqual(calls[index].params,[id]);
  }
});
