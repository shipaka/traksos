import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {fleetCostCapability} from '../src/services/fleetCostCapability.ts';
import {FLEET_COST_CAPABILITY_PATH,registerFleetCostRoutes} from '../src/http/fleetCostRoutes.ts';
const actor=(id:string):AuthUser=>({id,phone:'synthetic',name:null,roles:['client'],status:'active',owner_id:null});
test('cost capability reflects only live eligible owner with garage and default-off registrar',{timeout:90000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541241'),b=await t.login('+79996541242');
    const r=new Router();
    assert.equal(registerFleetCostRoutes(r,t.db),false);
    assert.equal(r.match('GET',FLEET_COST_CAPABILITY_PATH),null);
    assert.equal(registerFleetCostRoutes(r,t.db,{enabled:true}),true);
    const match=r.match('GET',FLEET_COST_CAPABILITY_PATH);
    assert.ok(match);assert.equal(match.route.auth,true);
    const call=async(user:AuthUser|null,query='')=>await match.route.handler({user,query:new URLSearchParams(query)});
    assert.deepEqual(await call(actor(a.id)),{enabled:false});
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    assert.deepEqual(await call(actor(a.id)),{enabled:true});
    assert.deepEqual(await call(actor(b.id)),{enabled:false});
    assert.deepEqual(await call(null),{enabled:false});
    assert.deepEqual(await call({...actor(a.id),roles:['client','driver']}),{enabled:false});
    assert.deepEqual(await call({...actor(a.id),owner_id:b.id}),{enabled:false});
    assert.deepEqual(await fleetCostCapability(t.db,false,actor(a.id)),{enabled:false});
    await assert.rejects(call(actor(a.id),'ownerId='+b.id),{status:400});
    await t.db.query('update users set delete_requested_at=now() where id=$1',[a.id]);
    assert.deepEqual(await call(actor(a.id)),{enabled:false});
    await t.db.query('update users set delete_requested_at=null,admin_preview_until=now()+interval \'1 hour\' where id=$1',[a.id]);
    assert.deepEqual(await call(actor(a.id)),{enabled:false});
    await t.db.query('update users set admin_preview_until=null where id=$1',[a.id]);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[v.id,b.id]);
    assert.deepEqual(await call(actor(a.id)),{enabled:false});
    assert.deepEqual(await call(actor(b.id)),{enabled:true});
    await t.db.query("update users set roles=array['driver'] where id=$1",[b.id]);
    assert.deepEqual(await call(actor(b.id)),{enabled:false});
  }finally{await t.close();}
});
