import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {appendMiniReportAnnotation,type MiniAnnotationProviders} from '../src/services/miniReportAnnotationStore.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const principal={actorId:id(1),reportOwnerId:id(2)};
const grant={...principal,reportId:id(3),organizationId:id(4),
  scope:{kind:'truck',id:id(5)},authorityEpoch:'epoch-1',canAnnotate:true};
const request={reportId:id(3),operationId:id(6),comment:'test',observedAt:100};
function harness(){
  const state={row:{owner_id:id(2),id:id(3),payload_text:'{"kind":"OFFLINE_IMPORT"}',
    garage_vehicle_id:id(5) as string|null,garage_trailer_id:null as string|null,diagnostic_order_id:null as string|null},
    history:[] as unknown[], grants:[grant] as unknown[], photoResponses:[[]] as unknown[],
    insertConfirmed:true, transactions:0, writes:0, calls:[] as string[]};
  const q={
    async one(sql:string,params:unknown[]=[]){
      if(sql.includes('from mini_private_reports')){state.calls.push('report');return state.row;}
      if(sql.includes('clock_timestamp')){state.calls.push('clock');return {ms:'200'};}
      if(sql.includes('insert into mini_report_annotation_events')){
        state.calls.push('insert');state.writes++;
        state.history.push(JSON.parse(String(params[3])));
        return state.insertConfirmed?{operation_id:params[2]}:null;
      }
      throw new Error('unexpected query');
    },
    async query(sql:string){
      if(!sql.includes('from mini_report_annotation_events'))throw new Error('unexpected query');
      state.calls.push('history');return state.history.map(event=>({event}));
    },
  } as unknown as Queryable;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    state.transactions++;const before=[...state.history];
    try{return await fn(q);}catch(e){state.history=before;throw e;}
  }} as Db;
  const providers:MiniAnnotationProviders={
    async lockedAuthority(){state.calls.push('authority');return state.grants.length>1?state.grants.shift():state.grants[0];},
    async lockedPhotos(){state.calls.push('photos');return state.photoResponses.length>1?state.photoResponses.shift():state.photoResponses[0];},
  };
  return {state,db,providers,run:(body:unknown=request)=>appendMiniReportAnnotation(db,providers,principal,body)};
}
test('locks authority before report, rechecks and appends exactly once',async()=>{
  const h=harness();
  assert.deepEqual(await h.run(),{kind:'accepted',operationId:id(6)});
  assert.deepEqual(h.state.calls,['authority','report','history','photos','authority','photos','clock','insert']);
  assert.deepEqual(await h.run(),{kind:'accepted',operationId:id(6)});
  assert.equal(h.state.writes,1);
});
test('same operation with changed content conflicts',async()=>{
  const h=harness();await h.run();
  assert.deepEqual(await h.run({...request,comment:'other'}),{kind:'conflict'});
  assert.equal(h.state.writes,1);
});
test('denied or unrelated authority cannot read report',async()=>{
  const h=harness();h.state.grants=[{...grant,actorId:id(9)}];
  assert.deepEqual(await h.run(),{kind:'unavailable'});
  assert.deepEqual(h.state.calls,['authority']);
});
test('rejects missing or ambiguous canonical association',async()=>{
  for(const other of [null,id(9)]){
    const h=harness();h.state.row.garage_vehicle_id=other;
    assert.deepEqual(await h.run(),{kind:'unavailable'});
  }
  const h=harness();h.state.row.garage_trailer_id=id(9);
  assert.deepEqual(await h.run(),{kind:'unavailable'});
});
test('authority epoch change during transaction denies append',async()=>{
  const h=harness();h.state.grants=[grant,{...grant,authorityEpoch:'epoch-2'}];
  assert.deepEqual(await h.run(),{kind:'unavailable'});
  assert.equal(h.state.writes,0);
});
test('no attachment evidence means no append; overbound history fails closed',async()=>{
  const h=harness();
  assert.deepEqual(await h.run({...request,photoIds:[id(8)]}),{kind:'unavailable'});
  h.state.history=Array.from({length:501},()=>({}));
  assert.deepEqual(await h.run(),{kind:'unavailable'});
  assert.equal(h.state.writes,0);
});
test('unconfirmed write throws, modeled transaction rolls back',async()=>{
  const h=harness();h.state.insertConfirmed=false;
  await assert.rejects(h.run(),/mini_annotation_insert_unconfirmed/);
  assert.equal(h.state.history.length,0);
});
test('invalid input and non-PG never open transaction',async()=>{
  const h=harness();
  assert.deepEqual(await h.run({...request,actorId:id(9)}),{kind:'invalid'});
  h.db.driver='mini';
  assert.deepEqual(await h.run(),{kind:'unavailable'});
  assert.equal(h.state.transactions,0);
});
