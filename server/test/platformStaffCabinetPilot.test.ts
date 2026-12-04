import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('platform owner assigns separate staff workspaces without global roles; live revocation and role isolation',{timeout:60000},async()=>{
  const t=await setup({platformStaffPilotEnabled:true});
  try{
    const owner=await t.login('+79990000001'),a=await t.login('+79996664801'),b=await t.login('+79996664802'),c=await t.login('+79996664803'),stranger=await t.login('+79996664804');
    const root='/api/platform-staff/cabinet';
    const api=(method:string,path:string,actor:typeof a,body?:unknown)=>t.api(method,path,body,actor.token);
    assert.equal(ok(await api('GET',root,owner)).canManage,true);
    assert.equal((await api('GET',root+'/manage',stranger)).status,403);
    assert.equal((await api('POST',root+'/invite',stranger,{phone:'+79996664801',role:'accountant'})).status,403);
    const ia=ok(await api('POST',root+'/invite',owner,{phone:'+79996664801',role:'accountant'}));
    assert.equal(ok(await api('GET',root,a)).assignments[0].state,'invited');
    assert.equal((await api('GET',root+'/'+ia.id+'/report/accountant',a)).status,403);
    assert.equal((await api('POST',root+'/'+ia.id+'/accept',stranger,{})).status,404);
    ok(await api('POST',root+'/'+ia.id+'/accept',a,{}));
    const ib=ok(await api('POST',root+'/invite',owner,{phone:'+79996664802',role:'analyst'}));
    const ic=ok(await api('POST',root+'/invite',owner,{phone:'+79996664803',role:'advertiser'}));
    ok(await api('POST',root+'/'+ib.id+'/accept',b,{}));
    ok(await api('POST',root+'/'+ic.id+'/accept',c,{}));
    await t.db.query("insert into ledger_entries(account,amount,kind,created_at) values ('platform',12345,'fee',(date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC')-interval '1 day')");
    const financial=ok(await api('GET',root+'/'+ia.id+'/report/accountant',a));
    assert.equal(financial.data.platformNet,'12345');
    assert.deepEqual(Object.keys(financial.data).sort(),['clientPaymentEntries','clientPayments','clientRefundEntries','entries','platformCredits','platformDebits','platformEntries','platformNet','refunds']);
    assert.equal(financial.data.platformCredits,'12345');
    assert.equal(financial.data.platformDebits,'0');
    await t.db.query("insert into ledger_entries(account,amount,kind,created_at) values ('platform',-345,'fee',(date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC')-interval '1 day'),('platform',999,'fee',clock_timestamp())");
    const detail=ok(await api('GET',root+'/'+ia.id+'/report/accountant',a)).data;
    assert.equal(detail.platformCredits,'12345');
    assert.equal(detail.platformDebits,'345');
    assert.equal(detail.platformNet,'12000');
    assert.equal(detail.platformEntries,'2');
    assert.equal(ok(await api('GET',root+'/'+ib.id+'/report/analyst',b)).data.orders,null);
    const marketing=ok(await api('GET',root+'/'+ic.id+'/report/advertiser',c));
    assert.equal(marketing.attribution,'unavailable');
    const before=BigInt(marketing.data.activePromotions);
    await t.db.query("insert into commission_campaigns(commission_pct,starts_at,ends_at,enabled,reason,created_by) values (5,clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour',true,'Synthetic pilot promotion',$1)",[owner.id]);
    assert.equal(BigInt(ok(await api('GET',root+'/'+ic.id+'/report/advertiser',c)).data.activePromotions),before+1n);
    const previous=ok(await api('GET',root+'/'+ic.id+'/report/advertiser',c)).data;
    await t.db.query(`insert into commission_campaigns(commission_pct,starts_at,ends_at,enabled,reason,created_by) values
      (5,clock_timestamp()+interval '1 day',clock_timestamp()+interval '2 days',true,'Synthetic scheduled',$1),
      (5,clock_timestamp()-interval '2 days',clock_timestamp()-interval '1 day',true,'Synthetic ended',$1),
      (5,clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour',false,'Synthetic disabled',$1)`,[owner.id]);
    const nextMarketing=ok(await api('GET',root+'/'+ic.id+'/report/advertiser',c));
    for(const k of ['scheduledPromotions','endedPromotions','disabledPromotions'])
      assert.equal(BigInt(nextMarketing.data[k]),BigInt(previous[k])+1n);
    assert.equal(nextMarketing.attribution,'unavailable');
    await t.db.query(`with people as (
      insert into users(phone,roles) select '+799966649'||lpad(n::text,2,'0'),array['client']::text[] from generate_series(1,10) n returning id
    ) insert into orders(client_id,created_by,service,zone_id,status,created_at)
      select id,id,'electric','spb','completed',(date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC')-interval '1 day' from people`);
    const cohort=ok(await api('GET',root+'/'+ib.id+'/report/analyst',b)).data;
    assert.deepEqual(cohort,{orders:'10',completedOrders:'10',unfulfilledOrders:'0',otherOrders:'0'});
    // One small nonempty outcome group: do not disclose the other groups
    // either, because their sum could reveal the small group's count.
    await t.db.query(`update orders set status='cancelled' where id=(select id from orders where service='electric' and status='completed' order by id limit 1)`);
    const suppressed=ok(await api('GET',root+'/'+ib.id+'/report/analyst',b)).data;
    assert.deepEqual(suppressed,{orders:'10',completedOrders:null,unfulfilledOrders:null,otherOrders:null});
    assert.equal((await api('GET',root+'/'+ia.id+'/report/analyst',a)).status,403);
    assert.equal((await api('GET',root+'/'+ia.id+'/report/accountant',b)).status,404);
    assert.equal((await api('GET','/api/admin/audit',a)).status,403);
    assert.equal((await api('POST',root+'/'+ia.id+'/report/accountant',a,{})).status,404);
    assert.deepEqual(await t.db.one('select roles,owner_id from users where id=$1',[a.id]),{roles:['client'],owner_id:null});
    ok(await api('POST',root+'/'+ia.id+'/end',owner,{}));
    assert.equal((await api('GET',root+'/'+ia.id+'/report/accountant',a)).status,403);
    assert.equal(ok(await api('GET',root,a)).assignments.length,0);
    assert.notEqual((await api('POST',root+'/'+ia.id+'/accept',a,{})).status,200);
    const next=ok(await api('POST',root+'/invite',owner,{phone:'+79996664801',role:'analyst'}));
    ok(await api('POST',root+'/'+next.id+'/accept',a,{}));
    assert.equal((await api('GET',root+'/'+ia.id+'/report/accountant',a)).status,403);
    assert.equal(ok(await api('GET',root+'/'+next.id+'/report/analyst',a)).role,'analyst');
    assert.ok(await t.db.one("select id from audit_log where action='platform.staff_ended' and target=$1",[ia.id]));
  }finally{await t.close();}
});

test('platform staff pilot is off by default',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664811');
    assert.deepEqual(ok(await t.api('GET','/api/platform-staff/cabinet',undefined,a.token)),{enabled:false,canManage:false,assignments:[]});
    assert.equal((await t.api('GET','/api/platform-staff/cabinet/manage',undefined,a.token)).status,404);
  }finally{await t.close();}
});
