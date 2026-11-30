import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';

test('group routes are absent by default; existing insurance agents route remains',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79991234961','client');
    for(const url of ['/api/insurance/group-capability','/api/insurance/groups'])
      assert.equal((await t.api('GET',url,undefined,owner.token)).status,404);
    assert.equal((await t.api('GET','/api/insurance/agents',undefined,owner.token)).status,200);
  }finally{await t.close();}
});

test('explicit group policy uses canonical HTTP schema, payer ACL and exact replay',{timeout:60000},async()=>{
  const t=await setup({insuranceGroupPolicy:{maxVehicles:2}});
  try{
    const owner=await t.login('+79991234962','client'),other=await t.login('+79991234963','client'),agent=await t.login('+79991234964','client');
    await t.db.query("update users set roles=array_append(roles,'insurer') where id=$1",[agent.id]);
    const vehicle={brand:'Scania',model:'R520',year:'2019',plate:'А961АА178',vin:'YS2R4X20001234561',
      category:'N3',bodyType:'тягач',enginePower:'500',maximumMass:'19000',emptyMass:'8600',
      chassisNumber:'CH-12345',registrationCertificate:'78AB012345',engineNumber:'D1234',
      trailerPlate:'',registrationRegion:'Санкт-Петербург',usage:'Грузоперевозки'};
    const car=(await t.db.one<{id:string}>('insert into vehicles(owner_id,brand,model,year,plate,vin) values($1,$2,$3,$4,$5,$6) returning id',
      [owner.id,vehicle.brand,vehicle.model,Number(vehicle.year),vehicle.plate,vehicle.vin]))!;
    assert.equal((await t.api('GET','/api/insurance/group-capability')).status,401);
    assert.deepEqual(ok(await t.api('GET','/api/insurance/group-capability',undefined,owner.token)),{enabled:true,maxVehicles:2});
    const group=ok(await t.api('POST','/api/insurance/groups',{retryKey:randomUUID(),vehicleIds:[car.id]},owner.token));
    const base='/api/insurance/groups/'+group.id,item=base+'/items/'+car.id;
    assert.equal((await t.api('GET',base,undefined,other.token)).status,404);
    assert.deepEqual(ok(await t.api('GET','/api/insurance/groups',undefined,other.token)).items,[]);
    const insurance={agentId:agent.id,consentToPartner:true,details:{applicant:{firstName:'Иван',lastName:'Тестов'},vehicle}};
    for(const invalid of [{...insurance,consentToPartner:false},{...insurance,details:{...insurance.details,vehicle:{...vehicle,vin:'x'}}}]){
      assert.equal((await t.api('POST',item,{insurance:invalid},owner.token)).status,400);
      assert.equal((await t.api('POST','/api/vehicle-service-requests',{kind:'insurance',vehicleId:car.id,insurance:invalid},owner.token)).status,400);
    }
    const created=ok(await t.api('POST',item,{insurance},owner.token));
    assert.equal(created.replayed,false);
    const replay=ok(await t.api('POST',item,{insurance},owner.token));
    assert.deepEqual(replay,{requestId:created.requestId,replayed:true,notification:'not_repeated'});
    assert.equal((await t.db.query('select id from vehicle_service_requests where owner_id=$1',[owner.id])).length,1);
    assert.equal(ok(await t.api('GET',base,undefined,owner.token)).allRequestsCreated,true);
    assert.equal(ok(await t.api('GET','/api/insurance/groups',undefined,owner.token)).items[0].id,group.id);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,other.id]);
    assert.deepEqual(ok(await t.api('GET',base,undefined,owner.token)).items,[{position:1,state:'unavailable'}]);
    assert.equal((await t.api('POST',item,{insurance},owner.token)).status,404);
    assert.equal((await t.db.query('select id from vehicle_service_requests where owner_id=$1',[owner.id])).length,1);
  }finally{await t.close();}
});
