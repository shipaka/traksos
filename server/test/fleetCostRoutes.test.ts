import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {FLEET_COST_REPORT_PATH,registerFleetCostRoutes} from '../src/http/fleetCostRoutes.ts';

const actor=(id:string):AuthUser=>({id,phone:'synthetic',name:null,roles:['client'],status:'active',owner_id:null});
const periods=[{from:'2026-10-01',toExclusive:'2026-10-08'},
  {from:'2026-11-01',toExclusive:'2026-11-08'}];
test('fleet cost route is default-off and never exposes another payer or full-cost claims',{timeout:90000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541211'),b=await t.login('+79996541212');
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id;
    const foreign=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'CF'},b.token)).id;
    const req={vehicleIds:[vehicle],periods};
    const r=new Router();
    assert.equal(registerFleetCostRoutes(r,t.db),false);
    assert.equal(r.match('POST',FLEET_COST_REPORT_PATH),null);
    assert.equal(registerFleetCostRoutes(r,t.db,{enabled:true}),true);
    assert.equal(r.match('GET',FLEET_COST_REPORT_PATH),null);
    const match=r.match('POST',FLEET_COST_REPORT_PATH);
    assert.ok(match);
    assert.equal(match.route.auth,true);
    const call=async(user:AuthUser|null,body:unknown=req,query='')=>
      await match.route.handler({user,body,query:new URLSearchParams(query)});
    const order=async(payer:string)=>(await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,vehicle_id,service,status)
      values($1,$1,$2,'electric','completed') returning id`,[payer,vehicle]))!.id;
    const own=await order(a.id),other=await order(b.id);
    for(const [id,kind,amount] of [[own,'payment',-1200],[own,'refund',200],[other,'payment',-9000]] as const)
      await t.db.query(`insert into ledger_entries(order_id,account,kind,amount,note,created_at)
        values($1,'client',$2,$3,'private fixture note','2026-10-02T09:00:00Z')`,[id,kind,amount]);
    const result:any=await call(actor(a.id));
    assert.equal(result.source,'order_ledger');
    assert.equal(result.bankVerified,false);
    assert.equal(result.distance,null);
    assert.equal(result.periods[0].coverage.actual,'partial');
    assert.equal(result.periods[0].vehicles[0].actualObservedKopecks,'1000');
    assert.equal(result.periods[0].vehicles[0].actualTotalKopecks,null);
    assert.equal(result.periods[0].vehicles[0].outstandingTotalKopecks,null);
    assert.ok(!JSON.stringify(result).includes(b.id));
    assert.ok(!JSON.stringify(result).includes('private fixture note'));
    await assert.rejects(call(null),{status:403});
    await assert.rejects(call(actor(b.id)),{status:403});
    await assert.rejects(call({...actor(a.id),roles:['client','driver']}),{status:403});
    await assert.rejects(call(actor(a.id),{...req,vehicleIds:[vehicle,foreign]}),{status:403});
    await assert.rejects(call(actor(a.id),{...req,vehicleIds:[vehicle,vehicle]}),{status:400});
    await assert.rejects(call(actor(a.id),{...req,payerId:b.id}),{status:400});
    await assert.rejects(call(actor(a.id),{...req,source:'combined'}),{status:400});
    await assert.rejects(call(actor(a.id),req,'payerId='+b.id),{status:400});
    await assert.rejects(call(actor(a.id),{...req,periods:[periods[0],periods[0]]}),{status:400});
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[vehicle,b.id]);
    await assert.rejects(call(actor(a.id)),{status:403});
    const newOwner:any=await call(actor(b.id));
    assert.equal(newOwner.periods[0].vehicles[0].actualObservedKopecks,'9000');
    assert.ok(!JSON.stringify(newOwner).includes(a.id));
    await t.db.query('update users set delete_requested_at=now() where id=$1',[b.id]);
    await assert.rejects(call(actor(b.id)),{status:403});
  }finally{await t.close();}
});
