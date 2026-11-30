import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {FleetCostReport,type FleetCostSource,type FleetDistanceSource} from '../src/services/fleetCostReport.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';
const actor=(id:string):AuthUser=>({id,phone:'synthetic',name:null,roles:['client'],status:'active',owner_id:null});
const periods=[{from:'2026-10-01',toExclusive:'2026-10-08'},{from:'2026-11-01',toExclusive:'2026-11-08'}];
const denied=(e:unknown)=>e instanceof HttpError&&e.status===403;
test('fleet report enforces live owner and vehicle scope before reading evidence',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541001'),b=await t.login('+79996541002');
    const own=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id as string;
    const foreign=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},b.token)).id as string;
    let calls=0;
    const source:FleetCostSource=async(q,c)=>{
      calls++;
      assert.equal(c.payerId,a.id);assert.deepEqual(c.vehicleIds,[own]);
      const state=await q.one<{transaction_read_only:string}>('show transaction_read_only');
      assert.equal(state?.transaction_read_only,'on');
      return {coverage:[{actual:'partial',outstanding:'unavailable'},{actual:'partial',outstanding:'unavailable'}],
        evidence:[{source:'fixture',operationId:'payment',payerId:a.id,vehicleId:own,category:'repair',date:'2026-10-02',kind:'actual',amountKopecks:'100'}]};
    };
    const report=new FleetCostReport(t.db,source);
    const req={vehicleIds:[own],periods};
    const value=await report.read(actor(a.id),req);
    assert.equal(value.periods[0].vehicles[0].actualObservedKopecks,'100');
    assert.equal(value.periods[0].vehicles[0].actualTotalKopecks,null);
    assert.equal(value.distance,null);
    await assert.rejects(report.read(actor(b.id),req),denied);
    await assert.rejects(report.read(actor(a.id),{vehicleIds:[own,foreign],periods}),denied);
    await assert.rejects(report.read({...actor(a.id),roles:['client','driver']},req),denied);
    await assert.rejects(report.read(actor(a.id),{...req,payerId:b.id}),e=>e instanceof HttpError&&e.status===400);
    await t.db.query('update users set delete_requested_at=now() where id=$1',[a.id]);
    await assert.rejects(report.read(actor(a.id),req),denied);
    await t.db.query('update users set delete_requested_at=null, roles=array[\'driver\'] where id=$1',[a.id]);
    await assert.rejects(report.read(actor(a.id),req),denied);
    assert.equal(calls,1);
  }finally{await t.close();}
});
test('malformed source fails closed; accidental writes roll back',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541003');
    const id=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id as string;
    const req={vehicleIds:[id],periods};
    const invalid=new FleetCostReport(t.db,async()=>({coverage:[],evidence:[]}));
    await assert.rejects(invalid.read(actor(a.id),req),/Invalid canonical fleet cost evidence/);
    const mutator=new FleetCostReport(t.db,async(q)=>{
      await q.query('update users set name=$2 where id=$1',[a.id,'unsafe fixture']);
      return {};
    });
    await assert.rejects(mutator.read(actor(a.id),req),e=>(e as {code?:string}).code==='25006');
    const u=await t.db.one<{name:string|null}>('select name from users where id=$1',[a.id]);
    assert.notEqual(u?.name,'unsafe fixture');
  }finally{await t.close();}
});

test('distance adapter uses the same read-only snapshot and authorized vehicle scope',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541004'),b=await t.login('+79996541005');
    const id=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id as string;
    const req={vehicleIds:[id],periods};
    let context:Parameters<FleetCostSource>[1]|undefined;
    let snapshot:string|undefined,calls=0;
    const source:FleetCostSource=async(q,c)=>{
      context=c;
      snapshot=(await q.one<{snapshot:string}>('select txid_current_snapshot()::text as snapshot'))?.snapshot;
      return {coverage:[{actual:'complete',outstanding:'unavailable'},{actual:'complete',outstanding:'unavailable'}],
        evidence:[{source:'fixture',operationId:'payment',payerId:a.id,vehicleId:id,category:'repair',date:'2026-10-02',kind:'actual',amountKopecks:'123'}]};
    };
    const record={payerId:a.id,vehicleId:id,...periods[0],coverage:'complete',metres:'2000'};
    const distance:FleetDistanceSource=async(q,c)=>{
      calls++;
      assert.equal(c,context);
      assert.ok(snapshot);
      assert.equal((await q.one<{snapshot:string}>('select txid_current_snapshot()::text as snapshot'))?.snapshot,snapshot);
      assert.equal((await q.one<{transaction_read_only:string}>('show transaction_read_only'))?.transaction_read_only,'on');
      return [record];
    };
    const service=new FleetCostReport(t.db,source,distance);
    const result=await service.read(actor(a.id),req);
    assert.equal(result.distance?.periods[0].vehicles[0].actualKopecksPerKm,'62');
    assert.equal(result.distance?.periods[1].vehicles[0].actualKopecksPerKm,null);
    await assert.rejects(service.read(actor(b.id),req),denied);
    assert.equal(calls,1);
    const foreign=await new FleetCostReport(t.db,source,async()=>[{...record,payerId:b.id}]).read(actor(a.id),req);
    assert.equal(foreign.distance?.rejectedRows,1);
    assert.equal(foreign.distance?.periods[0].vehicles[0].actualKopecksPerKm,null);
    assert.ok(!JSON.stringify(foreign).includes(b.id));
    const malformed=new FleetCostReport(t.db,source,async()=>[{...record,metres:2000}]);
    await assert.rejects(malformed.read(actor(a.id),req),/Invalid canonical fleet distance evidence/);
    const mutator=new FleetCostReport(t.db,source,async(q)=>{
      await q.query('update users set name=$2 where id=$1',[a.id,'unsafe distance fixture']);
      return [];
    });
    await assert.rejects(mutator.read(actor(a.id),req),e=>(e as {code?:string}).code==='25006');
  }finally{await t.close();}
});
