import test from 'node:test';
import assert from 'node:assert/strict';
import {AdminCaseCenter} from '../src/services/adminCaseCenter.ts';
import {currentStageAt} from '../../web/src/screens/dispatcherQueue20261209.ts';

test('dispatch uses authoritative departure time without a recent event',()=>{
  const at='2026-12-10T09:00:00.000Z';
  assert.equal(currentStageAt({id:'a',number:1,service:'tow',status:'en_route',is_sos:false,created_at:'2026-12-10T08:00:00Z',en_route_at:at,events:[]}),at);
});
test('case note retries reuse operation ID, not text equality',async()=>{
  const notes:any[]=[];
  const root='10000000-0000-4000-8000-000000000001';
  const actor={id:'10000000-0000-4000-8000-000000000002',roles:['admin']} as any;
  const tx={
    one:async(sql:string,args:any[])=>{
      if(sql.includes('for update'))return {id:root};
      if(sql.includes("data->>'operationId'"))return notes.find(n=>n.operationId===args[2])?{data:notes.find(n=>n.operationId===args[2])}:null;
      throw new Error('Unexpected query: '+sql);
    },
    query:async(sql:string,args:any[])=>{assert.match(sql,/insert into audit_log/);notes.push(args[2]);return [];},
  };
  const db={one:async()=>({id:root,case_root_id:null}),tx:async(fn:any)=>fn(tx)} as any;
  const service=new AdminCaseCenter(db);
  const a='10000000-0000-4000-8000-000000000003',b='10000000-0000-4000-8000-000000000004';
  await service.note(actor,root,'Проверено',a);
  await service.note(actor,root,'Проверено',a);
  assert.equal(notes.length,1);
  await assert.rejects(service.note(actor,root,'Другая запись',a));
  await service.note(actor,root,'Проверено',b);
  assert.equal(notes.length,2);
});
