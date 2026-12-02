import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('concurrent inspection creation and garage deletion preserve referential integrity', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const owner=await t.login('+79996665241');
    for(let i=0;i<6;i++){
      const car=ok(await t.api('POST','/api/vehicles',{
        brand:'Scania',model:'R',year:2018,plate:`А${940+i}АА178`,
      },owner.token));
      const url='/api/vehicles/'+car.id;
      const submit=()=>t.api('POST','/api/vehicle-service-requests',{
        vehicleId:car.id,kind:'inspection',comment:'Проверка',
      },owner.token);
      const remove=()=>t.api('DELETE',url,undefined,owner.token);
      // Alternate initiation order without sleeps or assuming a particular lock winner.
      const [first,second]=await Promise.all(i%2===0?[submit(),remove()]:[remove(),submit()]);
      const [created,deleted]=i%2===0?[first,second]:[second,first];
      const vehicle=await t.db.one('select id from vehicles where id=$1',[car.id]);
      const requests=await t.db.query('select id,vehicle_id,kind,owner_id from vehicle_service_requests where vehicle_id=$1',[car.id]);
      if(created.status===200){
        assert.equal(deleted.status,409);
        assert.equal(deleted.body.error,'vehicle_service_history_retained');
        assert.ok(vehicle);
        assert.equal(requests.length,1);
        assert.equal(requests[0].vehicle_id,car.id);
        assert.equal(requests[0].owner_id,owner.id);
        assert.equal(requests[0].kind,'inspection');
        assert.equal((await remove()).status,409);
      }else{
        assert.equal(created.status,404);
        assert.equal(deleted.status,200);
        assert.equal(vehicle,null);
        assert.equal(requests.length,0);
      }
    }
  }finally{await t.close();}
});
