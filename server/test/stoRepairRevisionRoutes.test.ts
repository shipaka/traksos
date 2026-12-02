import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { Router, type AuthUser } from '../src/http/router.ts';
import { registerStoRepairRevisionRoutes } from '../src/http/stoRepairRevisionRoutes.ts';

test('opt-in STO revision routes enforce live role and booking scope with strict versioned consent',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const s=await t.login('+79995557701','service'),other=await t.login('+79995557702','service');
    const u=await t.login('+79995557703'),outsider=await t.login('+79995557704');
    const center=ok(await t.api('PUT','/api/base',{name:'Учебная СТО',address:'Учебная 1',staff:{electric:'own'}},s.token));
    ok(await t.api('PUT','/api/base',{name:'Другая СТО',address:'Учебная 2'},other.token));
    ok(await t.api('POST','/api/admin/services/'+center.center.id+'/verify',{decision:'approved'},admin.token));
    const day=new Date(t.clock.now().getTime()+3*3600000).toISOString().slice(0,10);
    const booking=ok(await t.api('POST','/api/services/'+center.center.id+'/book',{need:'electric',day,arrival:'self'},u.token));
    await t.db.query("update service_bookings set status='diagnostics' where id=$1",[booking.id]);
    const actor=(id:string,role:string):AuthUser=>({id,roles:[role],status:'active',phone:'',name:null,owner_id:null});
    const station=actor(s.id,'service'),client=actor(u.id,'client');
    const foreignStation=actor(other.id,'service'),foreignClient=actor(outsider.id,'client');
    const router=new Router(),base='/api/sto-repair-revisions/'+booking.id;
    assert.equal(router.match('GET',base+'/station/history'),null);
    registerStoRepairRevisionRoutes(router,t.db);
    const invoke=async(method:string,suffix:string,user:AuthUser|null,body?:unknown,query='',urlBase=base):Promise<any>=>{
      const match=router.match(method,urlBase+suffix);assert.ok(match);
      assert.deepEqual(match.route.auth,[suffix.startsWith('/station/')?'service':'client']);
      return match.route.handler({user,body,params:match.params,query:new URLSearchParams(query)});
    };
    const state=(side:'station'|'customer',who:AuthUser)=>invoke('GET','/'+side+'/current',who);
    assert.equal((await state('station',station)).finalState,'no_revision');
    assert.equal((await state('customer',client)).revision,null);
    await assert.rejects(state('customer',foreignClient),{status:403});
    await assert.rejects(state('station',foreignStation),{status:403});
    await assert.rejects(invoke('GET','/customer/current',client,undefined,'version=1'),{status:400});
    const amounts={work:1500000,parts:3000000,workDiscount:100000,partsDiscount:0};
    const proposal={expectedVersion:0,amounts,requestKey:'route-request-0001'};
    await assert.rejects(invoke('GET','/station/history',null),{status:403});
    await assert.rejects(invoke('GET','/station/history',client),{status:403});
    await assert.rejects(invoke('GET','/customer/history',foreignClient),{status:403});
    await assert.rejects(invoke('GET','/station/history',foreignStation),{status:403});
    await assert.rejects(invoke('POST','/station/submit',foreignStation,proposal),{status:403});
    for(const b of [{...proposal,actorId:u.id},{...proposal,expectedVersion:'0'},
      {...proposal,amounts:{...amounts,total:1}},{...proposal,amounts:{...amounts,work:-1}},
      {...proposal,requestKey:'short'},{...proposal,amounts:{...amounts,workDiscount:1500001}}])
      await assert.rejects(invoke('POST','/station/submit',station,b),{status:400});
    await assert.rejects(invoke('POST','/station/submit',station,proposal,'force=true'),{status:400});
    await assert.rejects(invoke('GET','/station/history',station,undefined,'','/api/sto-repair-revisions/not-a-uuid'),{status:400});
    assert.equal((await invoke('POST','/station/submit',station,proposal)).version,1);
    assert.equal((await invoke('POST','/station/submit',station,proposal)).version,1);
    await assert.rejects(invoke('POST','/station/submit',station,{...proposal,amounts:{...amounts,work:2}}),{status:400});
    await assert.rejects(invoke('POST','/station/submit',station,{...proposal,amounts:{...amounts,work:1600000}}),{status:409});
    await assert.rejects(invoke('POST','/customer/decide',client,{version:1,decision:'withdrawn'}),{status:400});
    await assert.rejects(invoke('POST','/customer/decide',foreignClient,{version:1,decision:'accepted'}),{status:403});
    await assert.rejects(invoke('POST','/customer/decide',client,{version:2,decision:'accepted'}),{status:409});
    assert.equal((await state('customer',client)).finalState,'estimate_not_accepted');
    const accepted={version:1,decision:'accepted'};
    assert.equal((await invoke('POST','/customer/decide',client,accepted)).status,'accepted');
    assert.equal((await invoke('POST','/customer/decide',client,accepted)).status,'accepted');
    assert.equal((await state('station',station)).finalState,'not_ready');
    await assert.rejects(invoke('POST','/station/withdraw',station,{version:1}),{status:409});
    await assert.rejects(invoke('POST','/station/report-final',station,{version:1,generation:1}),{status:409});
    await t.db.query("update service_bookings set status='ready',ready_at=now(),works=array['Диагностика']::text[] where id=$1",[booking.id]);
    assert.equal((await state('customer',client)).finalState,'awaiting_station_report');
    assert.equal((await state('customer',client)).currentWork.generation,1);
    await assert.rejects(invoke('POST','/station/report-final',station,{version:1}),{status:400});
    await assert.rejects(invoke('POST','/station/report-final',station,{version:1,generation:0}),{status:409});
    await assert.rejects(invoke('POST','/customer/approve-final',client,{version:1,generation:1}),{status:409});
    assert.equal((await invoke('POST','/station/report-final',station,{version:1,generation:1})).reported,true);
    const reported=await state('customer',client);
    assert.equal(reported.finalState,'awaiting_customer_approval');
    assert.deepEqual(reported.recordedReport.works,['Диагностика']);
    assert.equal(reported.recordedReport.matchesCurrentWork,true);
    assert.equal(reported.recordedApprovalAt,null);
    await assert.rejects(invoke('POST','/customer/approve-final',client,{version:1,generation:1,paid:true}),{status:400});
    assert.equal((await invoke('POST','/customer/approve-final',client,{version:1,generation:1})).approved,true);
    assert.equal((await invoke('POST','/customer/approve-final',client,{version:1,generation:1})).approved,true);
    const approved=await state('station',station);
    assert.equal(approved.finalState,'approved');
    assert.ok(approved.recordedApprovalAt);
    assert.deepEqual(Object.keys(approved.recordedReport).sort(),['matchesCurrentWork','readyAt','reportedAt','works']);
    await t.db.query("update service_bookings set works=array['Изменённая работа']::text[] where id=$1",[booking.id]);
    const changed=await state('customer',client);
    assert.equal(changed.finalState,'report_changed');
    assert.equal(changed.recordedReport.matchesCurrentWork,false);
    assert.deepEqual(changed.recordedReport.works,['Диагностика']);
    assert.ok(changed.recordedApprovalAt);
    assert.equal(changed.currentWork.generation,2);
    await t.db.query("update service_bookings set works=array['Диагностика']::text[] where id=$1",[booking.id]);
    const restored=await state('customer',client);
    assert.equal(restored.finalState,'report_changed');
    assert.equal(restored.recordedReport.matchesCurrentWork,false);
    assert.equal(restored.currentWork.generation,3);
    await assert.rejects(invoke('POST','/customer/approve-final',client,{version:1,generation:1}),{status:409});
    await assert.rejects(invoke('POST','/customer/approve-final',client,{version:1,generation:3}),{status:409});
    for(const q of ['beforeVersion=1&beforeVersion=2','beforeVersion=0','beforeVersion=1.0','beforeVersion=9007199254740992','ownerId='+s.id])
      await assert.rejects(invoke('GET','/customer/history',client,undefined,q),{status:400});
    const h=await invoke('GET','/customer/history',client);
    assert.equal(h.items[0].totals.total,4400000);
    assert.deepEqual((await invoke('GET','/station/history',station,undefined,'beforeVersion=1')).items,[]);
    await t.db.query("update users set delete_requested_at=now() where id=$1",[u.id]);
    assert.equal((await state('station',station)).finalState,'participants_changed');
    await assert.rejects(state('customer',client),{status:403});
    await assert.rejects(invoke('GET','/customer/history',client),{status:403});
    await assert.rejects(invoke('POST','/customer/approve-final',client,{version:1,generation:1}),{status:403});
    await t.db.query("update users set roles=array_remove(roles,'service') where id=$1",[s.id]);
    await assert.rejects(state('station',station),{status:403});
    await assert.rejects(invoke('POST','/station/submit',station,proposal),{status:403});
    const stored=await t.db.one<{amount:number|null}>('select amount from service_bookings where id=$1',[booking.id]);
    assert.equal(stored?.amount,null);
    const counts=await t.db.one<{revisions:number;decisions:number;reports:number;approvals:number}>(`select
      (select count(*)::int from sto_repair_revisions where booking_id=$1) as revisions,
      (select count(*)::int from sto_repair_revision_decisions where booking_id=$1) as decisions,
      (select count(*)::int from sto_repair_final_reports where booking_id=$1) as reports,
      (select count(*)::int from sto_repair_final_approvals where booking_id=$1) as approvals`,[booking.id]);
    assert.deepEqual(counts,{revisions:1,decisions:1,reports:1,approvals:1});
  }finally{await t.close();}
});
