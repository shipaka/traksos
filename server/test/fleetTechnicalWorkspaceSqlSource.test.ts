import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetTechnicalWorkspaceSqlSource,type FleetTechnicalWorkspaceGrants} from '../src/services/fleetTechnicalWorkspaceSqlSource.ts';
import {buildFleetTechnicalWorkspace} from '../src/domain/fleetTechnicalWorkspace.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const org=id(1),vehicleId=id(2),defectId=id(3),requestId=id(4);
const actor:AuthUser={id:id(5),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const req={organizationId:org,audience:'mechanic' as const,period:null};
function fixture(){
  let authorized=true,grant=true,foreign=false;const calls:string[]=[];
  const q={
    async one(sql:string,p:unknown[]){
      calls.push(sql);assert.match(sql,/invalidated_at is null/);assert.match(sql,/m.member_role=\$3/);
      assert.deepEqual(p.slice(0,2),[actor.id,org]);return {authorized,vehicles:[{vehicleId,label:'Тягач'}]};
    },
    async query(sql:string,p:unknown[]){
      calls.push(sql);assert.equal(p[0],org);
      if(sql.includes('from fleet_defects')){assert.deepEqual(p[1],[vehicleId]);return [{vehicle_id:vehicleId,defect_id:defectId}];}
      if(sql.includes('from fleet_defect_events'))return [{vehicle_id:foreign?id(99):vehicleId,defect_id:defectId,sequence:1,event_id:id(6),actor_id:actor.id,at_ms:1,payload:{kind:'reported',description:'Дефект'}}];
      if(sql.includes('from fleet_procurement_requests'))return [{request_id:requestId}];
      if(sql.includes('from fleet_procurement_events'))return [
        {request_id:requestId,sequence:1,event_id:id(7),actor_id:actor.id,at_ms:1,payload:{kind:'drafted',reason:'Ремонт',lines:[{lineId:id(8),skuId:id(9),demandRef:id(10),quantity:1,unitPriceKopecks:100}]}},
        {request_id:requestId,sequence:2,event_id:id(11),actor_id:actor.id,at_ms:2,payload:{kind:'submitted'}}];
      throw Error(sql);
    }
  } as unknown as Queryable;
  const grants:FleetTechnicalWorkspaceGrants={
    async defectRegistry(tx,a,r,ids){assert.equal(tx,q);assert.equal(a.id,actor.id);assert.equal(r.organizationId,org);assert.deepEqual(ids,[vehicleId]);return grant;},
    async procurementAggregate(tx,a,o){assert.equal(tx,q);assert.equal(o,org);return grant;}
  };
  return {q,source:new FleetTechnicalWorkspaceSqlSource(grants),calls,deny:()=>{authorized=false;},noGrant:()=>{grant=false;},foreign:()=>{foreign=true;}};
}
const code=(c:string)=>(e:unknown)=>typeof e==='object'&&e!==null&&'code' in e&&e.code===c;
test('mechanic only reads scoped technical history; owner aggregate query never runs',async()=>{
  const f=fixture(),r=await f.source.read(f.q,actor,req,100);
  const summary=buildFleetTechnicalWorkspace(r.snapshot);
  assert.equal(summary.defects?.observedUnresolved,1);assert.equal(summary.purchases,null);
  assert.ok(!f.calls.some(c=>c.includes('fleet_procurement_')));
});
test('owner can get verified aggregate without prices; absent sources remain null',async()=>{
  const f=fixture(),r=await f.source.read(f.q,actor,{...req,audience:'owner'},100);
  const s=buildFleetTechnicalWorkspace(r.snapshot);
  assert.equal(s.purchases?.observedAwaitingApproval,1);assert.equal(s.stock,null);assert.equal(s.readiness,null);
  assert.ok(!JSON.stringify(s).includes('unitPriceKopecks'));
});
test('denied membership and missing technical grant do not query private histories',async()=>{
  const f=fixture();f.deny();await assert.rejects(f.source.read(f.q,actor,req,100),code('forbidden'));
  assert.equal(f.calls.length,1);
  const g=fixture();g.noGrant();const r=await g.source.read(g.q,actor,req,100);
  assert.equal(r.snapshot.defects,null);assert.equal(g.calls.length,1);
  await assert.rejects(new FleetTechnicalWorkspaceSqlSource().read(g.q,actor,req,100),code('forbidden'));
});
test('unexpected foreign stream fails closed',async()=>{
  const f=fixture();f.foreign();await assert.rejects(f.source.read(f.q,actor,req,100),code('invalid_workspace_sql_snapshot'));
});
