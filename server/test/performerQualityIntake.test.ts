import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {PerformerQualityIntake} from '../src/services/performerQualityIntake.ts';

test('quality intake links actual sources atomically without inferring fault or double counting',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const client=await t.login('+79996674001'), p=await t.login('+79996674002','master');
    const admin=await t.login('+79990000001');
    const actor=(id:string,roles:string[]):AuthUser=>({id,roles,status:'active',phone:'',name:null,owner_id:null});
    const a=actor(admin.id,['admin']);
    const makeOrder=async()=>{
      const id=ok(await t.api('POST','/api/orders',{service:'consult'},client.token)).order.id;
      await t.db.query("update orders set performer_id=$2,status='completed',completed_at=now() where id=$1",[id,p.id]);
      return id as string;
    };
    const order=await makeOrder(), other=await makeOrder();
    const dispute=async(id:string)=>(await t.db.one<{id:string}>(
      "insert into mod_cases(kind,title,opened_by,target_id,order_id) values ('dispute','fixture',$1,$2,$3) returning id",
      [client.id,p.id,id]))!.id;
    const d=await dispute(order), d2=await dispute(other);
    const w=(await t.db.one<{id:string}>(
      "insert into warranty_claims(order_id,case_root_id,client_id,filed_by,performer_id,defect_description,requested_remedy) values ($1,$1,$2,$2,$3,'Synthetic fixture defect','rework') returning id",
      [order,client.id,p.id]))!.id;
    const at=(await t.db.one<{at:Date}>('select now() as at'))!.at.getTime();
    const service=new PerformerQualityIntake(t.db);
    const input={sources:[{kind:'dispute' as const,id:d},{kind:'warranty' as const,id:w}],occurredAtMs:at,reason:'Investigate linked reports'};
    await assert.rejects(service.create(actor(client.id,['admin']),input),{status:403});
    await assert.rejects(service.create(a,{...input,sources:[input.sources[0]!,{kind:'dispute',id:d2}]}),{code:'quality_source_mismatch'});
    await assert.rejects(service.create(a,{...input,sources:[input.sources[0]!,input.sources[0]!]}),{code:'quality_duplicate_source'});
    const results=await Promise.all(Array.from({length:5},()=>service.create(a,input)));
    assert.equal(new Set(results.map(r=>r.causeId)).size,1);
    assert.equal(results.filter(r=>!r.replayed).length,1);
    const cause=results[0]!.causeId;
    assert.equal((await t.db.query('select id from performer_quality_source_links where cause_id=$1',[cause])).length,2);
    assert.deepEqual(await t.db.query('select state,severity,performer_at_fault from performer_quality_revisions where cause_id=$1',[cause]),
      [{state:'pending',severity:null,performer_at_fault:null}]);
    await assert.rejects(service.create(a,{...input,sources:[input.sources[0]!]}),{code:'quality_root_already_registered'});
    assert.equal((await t.db.query('select id from performer_quality_causes')).length,1);
  }finally{await t.close();}
});
