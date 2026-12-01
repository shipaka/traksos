import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {registerVehicleMaintenancePassportRoutes} from '../src/http/vehicleMaintenancePassportRoutes.ts';

const actor=(id:string):AuthUser=>({id,phone:'synthetic',name:null,roles:['client'],status:'active',owner_id:null});
test('passport route registrar stays disabled and validates all list and detail scope',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996542031'),b=await t.login('+79996542032');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const path='/api/vehicles/'+car.id+'/maintenance-passport';
    const r=new Router();
    assert.equal(registerVehicleMaintenancePassportRoutes(r,t.db),false);
    assert.equal(r.match('GET',path),null);
    assert.equal(registerVehicleMaintenancePassportRoutes(r,t.db,{enabled:true}),true);
    const call=async(url:string,user:AuthUser|null)=>{
      const u=new URL(url,'https://fixture.invalid'),m=r.match('GET',u.pathname);
      assert.ok(m);
      assert.equal(m.route.auth,true);
      return await m.route.handler({user,params:m.params,query:u.searchParams});
    };
    const own=actor(a.id),foreign=actor(b.id);
    const order=async(at:string)=>(await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,vehicle_id,service,status,completed_at)
      values ($1,$1,$2,'consult','completed',$3) returning id`,[a.id,car.id,at]))!.id;
    const older=await order('2026-11-20T12:00:00Z');
    const newer=await order('2026-11-21T12:00:00Z');
    const page:any=await call(path+'?limit=1',own);
    assert.equal(page.items[0].id,newer);
    assert.equal(page.hasMore,true);
    const q=new URLSearchParams({limit:'1',cursorAt:page.nextCursor.at,cursorSource:page.nextCursor.source,cursorId:page.nextCursor.id});
    const next:any=await call(path+'?'+q,own);
    assert.equal(next.items[0].id,older);
    assert.equal(next.nextCursor,null);
    const detail:any=await call(path+'/order/'+older,own);
    assert.equal(detail.id,older);
    assert.equal(detail.outcome,'not_applicable');
    for(const query of ['limit=0','limit=101','limit=1&limit=2','cursorAt=2026-11-20','payerId='+b.id,'limit=1.5','limit=01'])
      await assert.rejects(call(path+'?'+query,own),{status:400});
    await assert.rejects(call(path+'/order/'+older+'?limit=1',own),{status:400});
    await assert.rejects(call(path+'/invalid/'+older,own),{status:400});
    await assert.rejects(call(path+'/booking/'+older,own),{status:404});
    await assert.rejects(call(path,foreign),{status:404});
    await assert.rejects(call(path,null),{status:403});
    await assert.rejects(call(path,{...own,roles:['driver']}),{status:403});
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,b.id]);
    await assert.rejects(call(path+'/order/'+older,foreign),{status:404});
    await assert.rejects(call(path+'?'+q,own),{status:404});
    assert.deepEqual((await call(path,foreign) as any).items,[]);
  }finally{await t.close();}
});
