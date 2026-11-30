import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db, Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetReadinessReport, type ReadinessSource} from '../src/services/fleetReadinessReport.ts';
const actor:AuthUser={id:'owner',phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const period={fromMs:0,toMs:100};
function fixture(live=true){
  const calls:string[]=[];
  const q={
    async query(sql:string){calls.push(sql);return [];},
    async one(sql:string,args:unknown[]){calls.push(sql);assert.deepEqual(args,['owner']);return live?{id:'owner'}:null;},
  } as unknown as Queryable;
  const db={tx:async<T>(fn:(q:Queryable)=>Promise<T>)=>fn(q)} as Db;
  return {db,q,calls};
}

test('absent canonical source returns unavailable, never a zero or 100% report',async()=>{
  const {db,calls}=fixture();
  const r=await new FleetReadinessReport(db,undefined,()=>100).read(actor,period);
  assert.equal(r.status,'unavailable');assert.equal(r.report,null);
  assert.match(calls[0],/repeatable read read only/);
  assert.match(calls[1],/delete_requested_at is null/);
});

test('live owner and source share one read-only transaction and explicit scope',async()=>{
  const {db,q}=fixture();
  const source:ReadinessSource={async read(actual,id,p){
    assert.equal(actual,q);assert.equal(id,'owner');assert.deepEqual(p,period);
    return {kind:'available',ownerId:id,members:[{vehicleId:'a',...period}],
      evidence:[{vehicleId:'a',fromMs:0,toMs:25,state:'down',confirmed:true}]};
  }};
  const r=await new FleetReadinessReport(db,source,()=>100).read(actor,period);
  assert.equal(r.report?.downMs,25);assert.equal(r.report?.unknownMs,75);
  assert.equal(r.report?.coveragePct,25);assert.equal(r.report?.readinessPct,0);
});

test('driver, revoked owner and mismatched source scope are denied',async()=>{
  let reads=0;
  const source:ReadinessSource={async read(){reads++;return {kind:'available',ownerId:'another',members:[],evidence:[]};}};
  const check=(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===403;
  await assert.rejects(new FleetReadinessReport(fixture().db,source,()=>100)
    .read({...actor,roles:['driver']},period),check);
  await assert.rejects(new FleetReadinessReport(fixture(false).db,source,()=>100).read(actor,period),check);
  assert.equal(reads,0);
  await assert.rejects(new FleetReadinessReport(fixture().db,source,()=>100).read(actor,period),check);
  assert.equal(reads,1);
});

test('invalid, future or overly long windows rejected before accessing DB',async()=>{
  const {db,calls}=fixture();
  const service=new FleetReadinessReport(db,undefined,()=>100);
  const check=(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===400;
  for(const p of [{fromMs:0,toMs:101},{fromMs:5,toMs:5},{fromMs:0,toMs:1.2},{...period,ownerId:'other'}])
    await assert.rejects(service.read(actor,p),check);
  await assert.rejects(new FleetReadinessReport(db,undefined,()=>400*86400000)
    .read(actor,{fromMs:0,toMs:367*86400000}),check);
  assert.deepEqual(calls,[]);
});
