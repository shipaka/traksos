import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setup,ok} from './helpers.ts';

test('concurrent assigned-agent insurance intake and garage deletion retain a consistent request and thread', {timeout:60000}, async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996665251','client');
    const agent=await t.login('+79996665252','client');
    await t.db.query("update users set roles=array_append(roles,'insurer'), company_name='Fixture partner',status='active' where id=$1",[agent.id]);
    for(let i=0;i<4;i++){
      const plate=`А${950+i}АА178`;
      const v={brand:'Scania',model:'R520',year:'2019',plate,
        vin:`YS2R4X2000123456${i}`,category:'N3',bodyType:'седельный тягач',
        chassisNumber:'CH-12345',engineNumber:'D1234',enginePower:'500',
        maximumMass:'19000',emptyMass:'8600',registrationCertificate:'78AB012345',
        registrationRegion:'Санкт-Петербург',trailerPlate:'',usage:'Грузоперевозки'};
      const car=ok(await t.api('POST','/api/vehicles',{
        brand:v.brand,model:v.model,year:Number(v.year),plate,
      },owner.token));
      const submit=()=>t.api('POST','/api/vehicle-service-requests',{
        vehicleId:car.id,kind:'insurance',comment:'Fixture',
        insurance:{agentId:agent.id,consentToPartner:true,
          details:{applicant:{firstName:'Иван',lastName:'Тестов'},vehicle:v}},
      },owner.token);
      const remove=()=>t.api('DELETE','/api/vehicles/'+car.id,undefined,owner.token);
      const [a,b]=await Promise.all(i%2===0?[submit(),remove()]:[remove(),submit()]);
      const [created,deleted]=i%2===0?[a,b]:[b,a];
      const rows=await t.db.query('select id,owner_id,vehicle_id,assigned_to,status,insurance_stage from vehicle_service_requests where vehicle_id=$1',[car.id]);
      const present=await t.db.one('select id from vehicles where id=$1',[car.id]);
      if(created.status===200){
        assert.equal(deleted.status,409);
        assert.equal(deleted.body.error,'vehicle_service_history_retained');
        assert.ok(present);
        assert.deepEqual(rows,[{id:created.body.id,owner_id:owner.id,vehicle_id:car.id,
          assigned_to:agent.id,status:'sent_to_partner',insurance_stage:'received'}]);
        const thread=await t.db.query('select kind,sender_id from insurance_thread_messages where request_id=$1',[created.body.id]);
        assert.deepEqual(thread,[{kind:'status',sender_id:owner.id}]);
        const dossier=ok(await t.api('GET','/api/insurance/requests/'+created.body.id,undefined,agent.token));
        assert.equal(dossier.request.vehicle_id,car.id);
        assert.equal((await remove()).status,409);
      }else{
        assert.equal(created.status,404);
        assert.equal(deleted.status,200);
        assert.equal(present,null);
        assert.deepEqual(rows,[]);
      }
    }
    const counts=await t.db.one<{requests:string;messages:string}>(`select
      (select count(*)::text from vehicle_service_requests where owner_id=$1) as requests,
      (select count(*)::text from insurance_thread_messages where sender_id=$1) as messages`,[owner.id]);
    assert.equal(counts?.requests,counts?.messages);
  }finally{await t.close();}
});
