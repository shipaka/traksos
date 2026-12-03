import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {composeFleetDefectDeadlineRoutes} from '../src/http/fleetDefectDeadlineComposition.ts';
import {deadlineRegistryFactory,readDeadlineRegistry} from '../src/services/fleetDefectDeadlineRegistrySource.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const organizationId=id(1),actor:AuthUser={id:id(2),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const now=Date.parse('2026-12-03T08:00:00Z'),v=id(6),d=id(7),m=id(3);
const key={organization_id:organizationId,vehicle_id:v,defect_id:d};
const event=(sequence:number,payload:unknown,at_ms=now-10000)=>({...key,sequence,event_id:id(100+sequence),actor_id:actor.id,at_ms:String(at_ms),payload});
const reported=event(1,{kind:'reported',description:'Проверить тормозной механизм'});
const assigned=event(2,{kind:'assigned',responsibleId:id(9),dueMs:now-1000});
const status=(n:number)=>(e:unknown)=>typeof e==='object'&&e!==null&&'status' in e&&e.status===n;
function fixture(opts:{keys?:unknown[];events?:unknown[];labels?:unknown[];deny?:boolean;revoke?:boolean}={}){
  const calls:string[]=[];let tx=0;
  const db={driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){
    tx++;
    const q={async one(sql:string){
      if(sql.includes('from sessions'))return {expiry:'2027-01-01 00:00:00+00'};
      return {actorId:actor.id,organizationId,audience:'owner',membershipId:m,ownerMembershipId:m,ownerId:actor.id,
        vehicles:[{vehicleId:v,scopeId:null}]};
    },async query(sql:string,params:unknown[]){
      calls.push(sql);
      if(sql.includes('set transaction'))return [];
      if(sql.includes('from vehicles')){
        assert.deepEqual(params,[actor.id,[v],2]);return opts.labels??[{vehicleId:v,label:'Тягач'}];
      }
      if(sql.includes('from fleet_defect_events')){
        assert.deepEqual(params,[organizationId,[v],100001]);return opts.events??[reported,assigned];
      }
      if(sql.includes('from fleet_defects')){
        assert.deepEqual(params,[organizationId,[v],20001]);return opts.keys??[key];
      }
      throw Error('unexpected query');
    }} as Queryable;
    return fn(q);
  }} as Db;
  const r=new Router();
  assert.equal(composeFleetDefectDeadlineRoutes(r,db,{enabled:true,staffPilotEnabled:true,canonicalFactory:deadlineRegistryFactory,
    clock:()=>now,grants:{async read(_q,_a,c){
      if(opts.deny||opts.revoke&&tx===2)return null;
      return {...c,sessionEpoch:'account-generation',grantEpoch:'read-generation',
        vehicles:c.vehicles.map(x=>({...x,ownershipEpoch:'ownership-1',defectReadEpoch:'read-1'}))};
    }}}),true);
  const match=r.match('GET','/api/fleet/organizations/'+organizationId+'/defect-deadlines')!;
  return {calls,tx:()=>tx,run:()=>Promise.resolve().then(()=>match.route.handler({user:actor,params:match.params,
    headers:{authorization:'Bearer '+'A'.repeat(43)},query:new URLSearchParams('audience=owner&from=2026-12-03&to=2026-12-10')}))};
}
test('actual composed report reads canonical events and projects overdue without history',async()=>{
  const f=fixture(),r=await f.run();
  assert.equal(r.coverage,'complete');assert.equal(r.summary.observedOpen,1);assert.equal(r.summary.observedOverdue,1);
  const row=r.summary.inRange.items[0];assert.equal(row.vehicleLabel,'Тягач');assert.equal(row.assigned,true);
  assert.equal('history' in row,false);assert.equal('responsibleId' in row,false);assert.equal(f.tx(),2);
});
test('canonical registry denial before access and fresh denial before disclosure',async()=>{
  const denied=fixture({deny:true});await assert.rejects(denied.run(),status(403));
  assert.equal(denied.calls.some(s=>s.includes('from fleet_defect')),false);
  const revoked=fixture({revoke:true});await assert.rejects(revoked.run(),status(403));assert.equal(revoked.tx(),2);
});
test('foreign/missing/duplicate labels cannot authorize registry reads',async()=>{
  for(const labels of [[],[{vehicleId:id(99),label:'Чужая'}],[{vehicleId:v,label:' '}],
    [{vehicleId:v,label:'Тягач'},{vehicleId:v,label:'Тягач'}]]){
    const f=fixture({labels});await assert.rejects(f.run(),status(409));
    assert.equal(f.calls.some(s=>s.includes('from fleet_defect')),false);
  }
});
test('bad stream keys, missing events and broken event sequences fail closed',async()=>{
  for(const opts of [{keys:[{...key,organization_id:id(99)}]},{keys:[key,key]},{events:[]},
    {events:[{...reported,organization_id:id(99)}]},{events:[reported,{...assigned,sequence:3}]},
    {events:[reported,{...assigned,defect_id:id(99)}]}]){
    await assert.rejects(fixture(opts).run(),status(409));
  }
});
test('bounded oversized registry reports unavailable, not zero or truncated complete',async()=>{
  const f=fixture({keys:Array.from({length:20001},()=>key)}),r=await f.run();
  assert.equal(r.coverage,'unavailable');assert.equal(r.summary,null);
  assert.equal(f.calls.some(s=>s.includes('from fleet_defect_events')),false);
  const e=fixture({events:Array.from({length:100001},()=>reported)});
  const er=await e.run();assert.equal(er.coverage,'unavailable');assert.equal(er.summary,null);
});
test('empty authorized cohort needs no registry query; malformed cohort denied',async()=>{
  const q={async query(){throw Error('must not query');}} as unknown as Queryable;
  assert.deepEqual(await readDeadlineRegistry(q,organizationId,[],now),{complete:true,items:[]});
  await assert.rejects(readDeadlineRegistry(q,organizationId,[v,v],now),status(409));
});
