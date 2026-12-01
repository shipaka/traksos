import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {registerVehicleMaintenancePassportRoutes} from '../src/http/vehicleMaintenancePassportRoutes.ts';
import {vehicleMaintenancePassportCapability} from '../src/services/vehicleMaintenancePassportCapability.ts';

const actor=(id:string):AuthUser=>({id,phone:'synthetic',name:null,roles:['client'],status:'active',owner_id:null});
test('passport capability is default off and current owner scoped',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996542161'),b=await t.login('+79996542162');
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id as string;
    const path='/api/vehicles/'+vehicle+'/maintenance-passport/capability';
    const own=actor(a.id),other=actor(b.id);
    const disabled={enabled:false},enabled={enabled:true};
    const r=new Router();
    assert.equal(registerVehicleMaintenancePassportRoutes(r,t.db),false);
    assert.equal(r.match('GET',path),null);
    assert.deepEqual(await vehicleMaintenancePassportCapability(t.db,false,own,vehicle),disabled);
    assert.equal(registerVehicleMaintenancePassportRoutes(r,t.db,{enabled:true}),true);
    const call=async(user:AuthUser|null,url=path)=>{
      const u=new URL(url,'https://fixture.invalid'),m=r.match('GET',u.pathname);
      assert.ok(m);assert.equal(m.route.auth,true);
      return await m.route.handler({user,params:m.params,query:u.searchParams});
    };
    assert.deepEqual(await call(own),enabled);
    assert.deepEqual(await call(other),disabled);
    assert.deepEqual(await call(null),disabled);
    assert.deepEqual(await call({...own,roles:['client','driver']}),disabled);
    assert.deepEqual(await call({...own,owner_id:b.id}),disabled);
    assert.deepEqual(await call(own,path.replace(vehicle,'00000000-0000-4000-8000-000000000001')),disabled);
    await assert.rejects(call(own,path+'?ownerId='+b.id),{status:400});
    await assert.rejects(call(own,path.replace(vehicle,'invalid')),{status:400});
    await t.db.query('update users set delete_requested_at=now() where id=$1',[a.id]);
    assert.deepEqual(await call(own),disabled);
    await t.db.query("update users set delete_requested_at=null, roles=array['driver'] where id=$1",[a.id]);
    assert.deepEqual(await call(own),disabled);
    await t.db.query("update users set roles=array['client'] where id=$1",[a.id]);
    assert.deepEqual(await call(own),enabled);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[vehicle,b.id]);
    assert.deepEqual(await call(own),disabled);
    assert.deepEqual(await call(other),enabled);
    const list=r.match('GET',path.replace('/capability',''));
    assert.ok(list);
    await assert.rejects(async()=>list.route.handler({user:own,params:list.params,query:new URLSearchParams()}),{status:404});
    const result:any=await list.route.handler({user:other,params:list.params,query:new URLSearchParams()});
    assert.deepEqual(result.items,[]);
  }finally{await t.close();}
});
