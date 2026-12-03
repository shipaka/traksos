import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('platform owner assigns separate staff workspaces without global roles; live revocation and role isolation',{timeout:60000},async()=>{
  const t=await setup({platformStaffPilotEnabled:true,fleetStaffPilotEnabled:true});
  try{
    const owner=await t.login('+79990000001'),a=await t.login('+79996664801'),b=await t.login('+79996664802'),c=await t.login('+79996664803'),stranger=await t.login('+79996664804');
    const root='/api/platform-staff/cabinet';
    const api=(method:string,path:string,actor:typeof a,body?:unknown)=>t.api(method,path,body,actor.token);
    const profileBefore=ok(await api('GET','/api/me',a));
    const profileAfter=ok(await api('PATCH','/api/me',a,{name:'Pilot profile'}));
    assert.equal(profileBefore.platformStaffPilotEnabled,true);
    assert.equal(profileAfter.platformStaffPilotEnabled,true);
    assert.equal(profileBefore.fleetStaffPilotEnabled,true);
    assert.equal(profileAfter.fleetStaffPilotEnabled,true);
    assert.equal(profileAfter.name,'Pilot profile');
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
    assert.deepEqual(Object.keys(financial.data).sort(),['clientPayments','entries','platformNet','refunds']);
    assert.equal(ok(await api('GET',root+'/'+ib.id+'/report/analyst',b)).data.orders,null);
    const marketing=ok(await api('GET',root+'/'+ic.id+'/report/advertiser',c));
    assert.equal(marketing.attribution,'unavailable');
    const before=BigInt(marketing.data.activePromotions);
    await t.db.query("insert into commission_campaigns(commission_pct,starts_at,ends_at,enabled,reason,created_by) values (5,clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour',true,'Synthetic pilot promotion',$1)",[owner.id]);
    assert.equal(BigInt(ok(await api('GET',root+'/'+ic.id+'/report/advertiser',c)).data.activePromotions),before+1n);
    await t.db.query(`with people as (
      insert into users(phone,roles) select '+799966649'||lpad(n::text,2,'0'),array['client']::text[] from generate_series(1,10) n returning id
    ) insert into orders(client_id,created_by,service,zone_id,status,created_at)
      select id,id,'electric','spb','completed',(date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC')-interval '1 day' from people`);
    assert.equal(ok(await api('GET',root+'/'+ib.id+'/report/analyst',b)).data.orders,'10');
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
    const before=ok(await t.api('GET','/api/me',undefined,a.token));
    const after=ok(await t.api('PATCH','/api/me',{name:'Personal profile'},a.token));
    for(const profile of [before,after]){
      assert.equal(Object.hasOwn(profile,'platformStaffPilotEnabled'),false);
      assert.equal(Object.hasOwn(profile,'fleetStaffPilotEnabled'),false);
    }
    assert.deepEqual(ok(await t.api('GET','/api/platform-staff/cabinet',undefined,a.token)),{enabled:false,canManage:false,assignments:[]});
    assert.equal((await t.api('GET','/api/platform-staff/cabinet/manage',undefined,a.token)).status,404);
  }finally{await t.close();}
});
