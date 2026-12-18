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
    if(/where r\.id=\$1$/.test(sql))return data.filter(row=>row.id===params[0]);
    assert.match(sql,/limit 100 offset \$1$/);
    assert.equal(params.length,1);
    const offset=params[0];
    assert.equal(typeof offset,'number');
    assert.ok(Number.isInteger(offset)&&Number(offset)>=0);
    return data.slice(Number(offset),Number(offset)+100);
  }} as unknown as Db;
  const reports=new AdminAccessService(db);
  const old=number(1),unknown=number(102);
  const recent=await reports.listReports();
  assert.equal(recent.length,100);
  assert.ok(!recent.some(row=>row.id===old));
  assert.deepEqual(await reports.listReports(old),[{id:old}]);
  assert.deepEqual(await reports.listReports(unknown),[]);
  assert.match(calls[0].sql,/order by .*limit 100/);
  assert.deepEqual(calls[0].params,[0]);
  for(const [index,id] of [[1,old],[2,unknown]] as const){
    assert.match(calls[index].sql,/where r\.id=\$1$/);
    assert.ok(!calls[index].sql.includes(id));
    assert.deepEqual(calls[index].params,[id]);
  }
  assert.deepEqual(await reports.listReports(null,100),[{id:old}]);
  assert.match(calls[3].sql,/limit 100 offset \$1$/);
  assert.deepEqual(calls[3].params,[100]);
  assert.deepEqual(await reports.listReports(old,100),[{id:old}]);
  assert.match(calls[4].sql,/where r\.id=\$1$/);
  assert.deepEqual(calls[4].params,[old]);
});
