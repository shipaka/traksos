import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {setup} from './helpers.ts';
import {Router,parse,type AuthUser} from '../src/http/router.ts';
import {registerInsuranceGroupRoutes} from '../src/http/insuranceGroupRoutes.ts';

test('group route adapter is opt-in and dispatches notification only after first committed item',async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const owner=await t.login('+79991234941','client'),other=await t.login('+79991234942','client'),agent=await t.login('+79991234943','client');
    await t.db.query("update users set roles=array_append(roles,'insurer') where id=$1",[agent.id]);
    const actor=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[owner.id]))!;
    const foreign=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[other.id]))!;
    const vehicle={brand:'Scania',model:'R520',year:'2019',plate:'А961АА178',vin:'YS2R4X20001234561',
      category:'N3',bodyType:'тягач',enginePower:'500',maximumMass:'19000',emptyMass:'8600',
      chassisNumber:'CH-12345',registrationCertificate:'78AB012345',engineNumber:'D1234',
      trailerPlate:'',registrationRegion:'Санкт-Петербург',usage:'Грузоперевозки'};
    const car=(await t.db.one<{id:string}>('insert into vehicles(owner_id,brand,model,year,plate,vin) values($1,$2,$3,$4,$5,$6) returning id',[owner.id,vehicle.brand,vehicle.model,Number(vehicle.year),vehicle.plate,vehicle.vin]))!;
    // Adapter test: stand-in parser; full existing manual schema must be
    // supplied by app integration, not replaced by this test fixture.
    const schema=z.object({agentId:z.string().uuid(),consentToPartner:z.literal(true),
      details:z.object({applicant:z.object({firstName:z.string().min(1),lastName:z.string().min(1)}),
        vehicle:z.record(z.string())}).strict()}).strict();
    let parsed=0,notified=0;
    const options={
      parseManualInsurance:(value:unknown)=>{parsed++;return parse(schema,value);},
      notifyCreated:async(event:{ownerId:string;agentId:string;vehicleId:string;requestId:string})=>{
        notified++;
        assert.equal(event.ownerId,owner.id);
        assert.equal(event.agentId,agent.id);
        assert.equal(event.vehicleId,car.id);
        assert.ok(await t.db.one('select id from vehicle_service_requests where id=$1',[event.requestId]));
        throw new Error('synthetic notification failure');
      },
    };
    const r=new Router();
    assert.equal(registerInsuranceGroupRoutes(r,t.db,options),false);
    assert.equal(r.match('POST','/api/insurance/groups'),null);
    assert.throws(()=>registerInsuranceGroupRoutes(r,t.db,{...options,enabled:true}),/insurance_group_limit_required/);
    assert.equal(registerInsuranceGroupRoutes(r,t.db,{...options,enabled:true,maxVehicles:1}),true);
    const call=async(method:string,path:string,user:AuthUser,body?:unknown)=>{
      const match=r.match(method,path);
      assert.ok(match);
      assert.equal(match.route.auth,true);
      return match.route.handler({user,body,params:match.params}) as Promise<any>;
    };
    const draft={retryKey:randomUUID(),vehicleIds:[car.id]};
    await assert.rejects(call('POST','/api/insurance/groups',actor,{...draft,extra:1}),{status:400});
    await assert.rejects(call('POST','/api/insurance/groups',actor,{...draft,vehicleIds:[car.id,car.id]}),{status:400});
    const group=await call('POST','/api/insurance/groups',actor,draft);
    const path='/api/insurance/groups/'+group.id;
    const itemPath=path+'/items/'+car.id;
    await assert.rejects(call('GET',path,foreign),{status:404});
    const insurance={agentId:agent.id,consentToPartner:true,details:{applicant:{firstName:'Иван',lastName:'Тестов'},vehicle}};
    await assert.rejects(call('POST',itemPath,actor,{insurance:{...insurance,consentToPartner:false}}),{status:400});
    assert.equal(parsed,0);
    await assert.rejects(call('POST',itemPath,actor,{insurance:{...insurance,details:{}}}),{status:400});
    assert.equal(notified,0);
    const first=await call('POST',itemPath,actor,{insurance});
    assert.equal(first.replayed,false);
    assert.equal(first.notification,'unknown');
    const replay=await call('POST',itemPath,actor,{insurance});
    assert.deepEqual(replay,{requestId:first.requestId,replayed:true,notification:'not_repeated'});
    assert.equal(notified,1);
    const progress=await call('GET',path,actor);
    assert.equal(progress.allRequestsCreated,true);
    assert.deepEqual(progress.retryVehicleIds,[]);
  }finally{await t.close();}
});
