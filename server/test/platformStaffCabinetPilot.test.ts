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
    assert.equal((await api('GET',root+'/manage?state=ended&role=accountant',stranger)).status,403);
    for(const query of ['limit=0','limit=51','state=active&state=ended','role=admin','cursor=bad','extra=1'])
      assert.equal((await api('GET',root+'/manage?'+query,owner)).status,400);
    assert.equal((await api('GET',root+'/manage?cursor=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',owner)).status,400);
    assert.equal((await api('GET',root+'?role=accountant',a)).status,400);
    assert.equal((await api('POST',root+'/invite',owner,{phone:'extra +79996664801',role:'accountant'})).status,400);
    assert.equal((await api('POST',root+'/invite',stranger,{phone:'+79996664801',role:'accountant'})).status,403);
    const rawStaff=(path:string,body:string,contentType='application/json')=>fetch(t.base+path,{method:'POST',
      headers:{authorization:'Bearer '+owner.token,'content-type':contentType},body});
    for(const raw of ['{"phone":"+79996664801","phone":"+79996664802","role":"accountant"}',
      '{"phone":"+79996664801","role":"accountant","role":"analyst"}',
      '{"phone":"+79996664801","\\u0072ole":"accountant"}',
      '{"phone":"+79996664801","role":"accountant","extra":1}','null','[]','{}']){
      assert.equal((await rawStaff(root+'/invite',raw)).status,400);
    }
    assert.equal((await rawStaff(root+'/invite',' '.repeat(1025))).status,413);
    assert.equal((await rawStaff(root+'/invite','{"phone":"+79996664801","role":"accountant"}','text/plain')).status,400);
    assert.equal((await rawStaff(root+'/invite/','{"phone":"+79996664801","role":"accountant"}')).status,400);
    assert.equal((await api('GET',root+'/manage/summary/',owner)).status,400);
    assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from audit_log where action='platform.staff_invite_attempt'"))?.n,0);
    const ia=ok(await api('POST',root+'/invite',owner,{phone:'+79996664801',role:'accountant'}));
    const encodedId='%'+ia.id.charCodeAt(0).toString(16)+ia.id.slice(1);
    assert.equal((await api('POST',root+'/'+encodedId+'/accept',a,{})).status,400);
    assert.equal((await rawStaff(root+'/'+ia.id+'/end','{"x":1,"x":2}')).status,400);
    assert.equal(ok(await api('GET',root,a)).assignments[0].state,'invited');
    assert.equal((await api('GET',root+'/'+ia.id+'/report/accountant',a)).status,403);
    assert.equal((await api('POST',root+'/'+ia.id+'/accept',stranger,{})).status,404);
    assert.equal((await api('POST',root+'/'+ia.id+'/accept',a,{role:'advertiser'})).status,400);
    assert.equal((await api('POST',root+'/'+ia.id+'/accept?force=true',a,{})).status,400);
    ok(await api('POST',root+'/'+ia.id+'/accept',a,{}));
    const ib=ok(await api('POST',root+'/invite',owner,{phone:'+79996664802',role:'analyst'}));
    const ic=ok(await api('POST',root+'/invite',owner,{phone:'+79996664803',role:'advertiser'}));
    ok(await api('POST',root+'/'+ib.id+'/accept',b,{}));
    ok(await api('POST',root+'/'+ic.id+'/accept',c,{}));
    const directory=ok(await api('GET',root+'/manage?state=active&role=accountant',owner));
    assert.deepEqual(directory.items.map((row:any)=>row.id),[ia.id]);
    assert.deepEqual(Object.keys(directory.items[0]).sort(),['acceptedAt','endedAt','expiresAt','id','invitedAt','name','role','state','access'].sort());
    assert.equal(directory.nextCursor,null);
    assert.equal(directory.items[0].access,'eligible');
    const summaryPath=root+'/manage/summary';
    const historyPath=(id:string)=>root+'/manage/'+id+'/history';
    const summary=ok(await api('GET',summaryPath,owner));
    assert.deepEqual(summary.roles.map((row:any)=>[row.role,row.active,row.blocked,row.invited,row.expired,row.ended]),
      [['accountant','1','0','0','0','0'],['advertiser','1','0','0','0','0'],['analyst','1','0','0','0','0']]);
    assert.equal((await api('GET',summaryPath,a)).status,403);
    assert.equal((await api('GET',historyPath(ia.id),a)).status,403);
    assert.equal((await api('GET',historyPath(ia.id),stranger)).status,403);
    assert.equal((await api('GET',historyPath('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),owner)).status,404);
    assert.equal((await api('GET',summaryPath+'?role=accountant',owner)).status,400);
    assert.equal((await api('GET',historyPath(ia.id)+'?raw=1',owner)).status,400);
    // The existing eligibility policy disallows pending deletion, without
    // ending the assignment or granting a different role.
    await t.db.query('update users set delete_requested_at=clock_timestamp() where id=$1',[a.id]);
    const blockedPage=ok(await api('GET',root+'/manage?state=blocked&role=accountant',owner));
    assert.deepEqual(blockedPage.items.map((row:any)=>[row.id,row.state,row.access]),[[ia.id,'active','blocked']]);
    assert.deepEqual(ok(await api('GET',summaryPath,owner)).roles.find((r:any)=>r.role==='accountant'),
      {role:'accountant',active:'1',blocked:'1',invited:'0',expired:'0',ended:'0'});
    assert.equal(ok(await api('GET',root,a)).assignments.length,0);
    assert.equal((await api('GET',root+'/'+ia.id+'/report/accountant',a)).status,403);
    assert.equal((await api('GET',root+'/manage?state=blocked',stranger)).status,403);
    await t.db.query('update users set delete_requested_at=null where id=$1',[a.id]);
    assert.equal(ok(await api('GET',root+'/manage?state=blocked',owner)).items.length,0);
    assert.equal(ok(await api('GET',root+'/manage?state=active&role=accountant',owner)).items[0].access,'eligible');
    const acceptedHistory=ok(await api('GET',historyPath(ia.id),owner));
    assert.equal(acceptedHistory.assignmentId,ia.id);
    assert.equal(acceptedHistory.role,'accountant');
    assert.equal(acceptedHistory.coverage,'complete');
    assert.deepEqual(acceptedHistory.events.map((e:any)=>[e.type,e.actor]),[['invited','owner'],['accepted','employee']]);
    assert.ok(acceptedHistory.events.every((e:any)=>Object.keys(e).sort().join(',')==='actor,at,type'));
    const pageIds:string[]=[];
    let cursor:string|null=null;
    for(let i=0;i<3;i++){
      const page=ok(await api('GET',root+'/manage?state=active&limit=1'+(cursor?'&cursor='+cursor:''),owner));
      assert.equal(page.items.length,1);
      pageIds.push(page.items[0].id);cursor=page.nextCursor;
    }
    assert.equal(cursor,null);
    assert.deepEqual([...pageIds].sort(),[ia.id,ib.id,ic.id].sort());
    assert.equal((await api('GET',root+'/'+ia.id+'/report/accountant?limit=1',a)).status,400);
    // Expiration/reinvite: close the old invitation under lock and retain the audit.
    const old=ok(await api('POST',root+'/invite',owner,{phone:'+79996664804',role:'advertiser'}));
    await t.db.query("update platform_staff_cabinet_assignments set invited_at=clock_timestamp()-interval '2 hours',expires_at=clock_timestamp()-interval '1 hour' where id=$1",[old.id]);
    assert.equal(ok(await api('GET',root,stranger)).assignments.length,0);
    assert.equal((await api('POST',root+'/'+old.id+'/accept',stranger,{})).status,409);
    assert.deepEqual(ok(await api('GET',root+'/manage?state=expired',owner)).items.map((row:any)=>row.id),[old.id]);
    const replacement=ok(await api('POST',root+'/invite',owner,{phone:'+79996664804',role:'advertiser'}));
    assert.notEqual(replacement.id,old.id);
    assert.ok(await t.db.one("select id from audit_log where action='platform.staff_invitation_expired' and target=$1",[old.id]));
    assert.equal((await api('POST',root+'/'+old.id+'/accept',stranger,{})).status,409);
    ok(await api('POST',root+'/'+replacement.id+'/end',stranger,{}));
    assert.deepEqual(ok(await api('GET',root+'/manage?state=ended&role=advertiser',owner)).items.map((row:any)=>row.id).sort(),[old.id,replacement.id].sort());
    assert.equal(ok(await api('GET',root,stranger)).assignments.length,0);
    const expiredHistory=ok(await api('GET',historyPath(old.id),owner));
    const declinedHistory=ok(await api('GET',historyPath(replacement.id),owner));
    assert.equal(expiredHistory.coverage,'complete');
    assert.deepEqual(expiredHistory.events.map((e:any)=>[e.type,e.actor]),[['invited','owner'],['expired','owner']]);
    assert.equal(declinedHistory.coverage,'complete');
    assert.deepEqual(declinedHistory.events.map((e:any)=>[e.type,e.actor]),[['invited','owner'],['ended','employee']]);
    const afterDecline=ok(await api('GET',summaryPath,owner)).roles.find((r:any)=>r.role==='advertiser');
    assert.deepEqual(afterDecline,{role:'advertiser',active:'1',blocked:'0',invited:'0',expired:'0',ended:'2'});
    await t.db.query("insert into ledger_entries(account,amount,kind,created_at) values ('platform',12345,'fee',(date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC')-interval '1 day')");
    const financial=ok(await api('GET',root+'/'+ia.id+'/report/accountant',a));
    assert.equal(financial.data.platformNet,'12345');
    assert.deepEqual(Object.keys(financial.data).sort(),['clientPayments','entries','platformNet','refunds']);
    const ledgerPath=root+'/'+ia.id+'/report/accountant/ledger';
    const initialLedger=ok(await api('GET',ledgerPath,a));
    assert.equal(initialLedger.role,'accountant');
    assert.equal(initialLedger.source,'ledger_entries');
    assert.equal(initialLedger.unit,'kopecks');
    assert.deepEqual(initialLedger.period,financial.period);
    assert.ok(initialLedger.rows.some((row:any)=>row.account==='platform'&&row.kind==='fee'&&row.net==='12345'));
    assert.equal((await api('GET',ledgerPath,owner)).status,403);
    assert.equal((await api('GET',ledgerPath,b)).status,404);
    assert.equal((await api('GET',root+'/'+ib.id+'/report/accountant/ledger',b)).status,403);
    assert.equal((await api('GET',ledgerPath+'?period=2026-01',a)).status,400);
    await t.db.query(`insert into ledger_entries(account,kind,amount,note,created_at) values
      ('client','payment',-10000,'private test note',(date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC')-interval '1 day'),
      ('performer','earning',8500,null,(date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC')-interval '1 day'),
      ('platform','fee',1500,null,(date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC')-interval '1 day'),
      ('private_account','private_kind',7,null,(date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC')-interval '1 day'),
      ('platform','fee',999999,null,date_trunc('month',clock_timestamp() at time zone 'UTC') at time zone 'UTC')`);
    const expanded=ok(await api('GET',ledgerPath,a));
    assert.equal(BigInt(expanded.totals.entries),BigInt(initialLedger.totals.entries)+4n);
    assert.equal(BigInt(expanded.totals.positive),BigInt(initialLedger.totals.positive)+10007n);
    assert.equal(BigInt(expanded.totals.negative),BigInt(initialLedger.totals.negative)+10000n);
    assert.equal(BigInt(expanded.totals.net),BigInt(initialLedger.totals.net)+7n);
    assert.equal(BigInt(expanded.totals.otherEntries),BigInt(initialLedger.totals.otherEntries)+1n);
    assert.ok(expanded.rows.some((row:any)=>row.account==='other'&&row.kind==='other'&&row.net==='7'));
    assert.ok(!JSON.stringify(expanded).includes('private test note'));
    assert.ok(!JSON.stringify(expanded).includes('private_account'));
    assert.ok(!JSON.stringify(expanded).includes('private_kind'));
    const dailyPath=root+'/'+ia.id+'/report/accountant/ledger-daily/';
    const dailyBefore=ok(await api('GET',dailyPath+'7d',a));
    assert.equal(dailyBefore.timezone,'Europe/Moscow');
    assert.equal(dailyBefore.coverage,'external_unverified');
    assert.equal(dailyBefore.rows.length,7);
    await t.db.query(`with b as (
      select (statement_timestamp() at time zone 'Europe/Moscow')::date as today
    ) insert into ledger_entries(account,kind,amount,created_at)
      select 'platform','fee',7,((today-7)::timestamp at time zone 'Europe/Moscow') from b
      union all select 'client','payment',-3,((today-1)::timestamp at time zone 'Europe/Moscow') from b
      union all select 'platform','fee',999999,(today::timestamp at time zone 'Europe/Moscow') from b
      union all select 'platform','fee',999999,((today-8)::timestamp at time zone 'Europe/Moscow') from b`);
    const daily=ok(await api('GET',dailyPath+'7d',a));
    assert.equal(BigInt(daily.totals.entries),BigInt(dailyBefore.totals.entries)+2n);
    assert.equal(BigInt(daily.totals.net),BigInt(dailyBefore.totals.net)+4n);
    assert.equal(BigInt(daily.totals.platformNet),BigInt(dailyBefore.totals.platformNet)+7n);
    assert.equal(BigInt(daily.rows[0].net),BigInt(dailyBefore.rows[0].net)+7n);
    assert.equal(BigInt(daily.rows[6].net),BigInt(dailyBefore.rows[6].net)-3n);
    assert.equal(ok(await api('GET',dailyPath+'30d',a)).rows.length,30);
    assert.ok([28,29,30,31].includes(ok(await api('GET',dailyPath+'month',a)).rows.length));
    assert.equal((await api('GET',dailyPath+'999d',a)).status,400);
    assert.equal((await api('GET',dailyPath+'7d?from=2026-01-01',a)).status,400);
    assert.equal((await api('GET',dailyPath+'7d',owner)).status,403);
    assert.equal((await api('GET',dailyPath+'7d',b)).status,404);
    assert.equal((await api('GET',root+'/'+ib.id+'/report/accountant/ledger-daily/7d',b)).status,403);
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
    const firstActive=ok(await api('GET',root+'/manage?state=active&limit=1',owner));
    assert.equal((await api('POST',root+'/'+ia.id+'/end',owner,{reason:'unsupported'})).status,400);
    ok(await api('POST',root+'/'+ia.id+'/end',owner,{}));
    const history=ok(await api('GET',root+'/manage?state=ended&role=accountant',owner));
    assert.deepEqual(history.items.map((row:any)=>row.id),[ia.id]);
    assert.ok(history.items[0].acceptedAt);
    assert.ok(history.items[0].endedAt);
    const revokedHistory=ok(await api('GET',historyPath(ia.id),owner));
    assert.equal(revokedHistory.coverage,'complete');
    assert.deepEqual(revokedHistory.events.map((e:any)=>[e.type,e.actor]),[['invited','owner'],['accepted','employee'],['ended','owner']]);
    await t.db.query("insert into audit_log(actor_id,action,target,data) values($1,'platform.staff_accepted',$2,$3)",[stranger.id,ia.id,{role:'accountant',subjectId:a.id}]);
    const incomplete=ok(await api('GET',historyPath(ia.id),owner));
    assert.equal(incomplete.coverage,'partial');
    assert.deepEqual(incomplete.events,revokedHistory.events);
    assert.ok(!JSON.stringify(incomplete).includes(stranger.id));
    assert.equal((await api('GET',root+'/manage?state=active&limit=1&cursor='+ia.id,owner)).status,200);
    assert.ok(firstActive.nextCursor);
    assert.equal((await api('GET',root+'/'+ia.id+'/report/accountant',a)).status,403);
    assert.equal((await api('GET',ledgerPath,a)).status,403);
    assert.equal((await api('GET',dailyPath+'7d',a)).status,403);
    assert.equal(ok(await api('GET',root,a)).assignments.length,0);
    assert.notEqual((await api('POST',root+'/'+ia.id+'/accept',a,{})).status,200);
    const next=ok(await api('POST',root+'/invite',owner,{phone:'+79996664801',role:'analyst'}));
    ok(await api('POST',root+'/'+next.id+'/accept',a,{}));
    assert.equal((await api('GET',root+'/'+ia.id+'/report/accountant',a)).status,403);
    assert.equal(ok(await api('GET',root+'/'+next.id+'/report/analyst',a)).role,'analyst');
    assert.ok(await t.db.one("select id from audit_log where action='platform.staff_ended' and target=$1",[ia.id]));
    // Exercise a request context authenticated before logout, not merely a
    // request rejected by the ordinary HTTP gateway before entering the module.
    const {PlatformStaffCabinetPilot}=await import('../src/services/platformStaffCabinetPilot.ts');
    const {bindStaffSession,staffInviteAttemptLimit,staffInviteAttemptAction}=await import('../src/services/platformStaffSession.ts');
    const raw=await t.db.one<import('../src/http/router.ts').AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[a.id]);
    assert.ok(raw);
    const stale=bindStaffSession(raw,'Bearer '+a.token);
    const service=new PlatformStaffCabinetPilot(t.db);
    assert.equal((await service.report(stale,next.id,'analyst')).role,'analyst');
    await t.db.query('delete from sessions where token_hash=$1',[stale.sessionHash]);
    await assert.rejects(()=>service.report(stale,next.id,'analyst'),{status:401});
    await assert.rejects(()=>service.discover(stale),{status:401});
    await assert.rejects(()=>service.end(stale,next.id),{status:401});
    assert.equal((await api('GET',root,a)).status,401);
    const surviving=await t.db.one<{ended_at:Date|null}>('select ended_at from platform_staff_cabinet_assignments where id=$1',[next.id]);
    assert.ok(surviving);
    assert.equal(surviving.ended_at,null);
    // A valid but nonexistent target consumes admission; it does not produce
    // an assignment or store the attempted recipient in the admission log.
    const initial=await t.db.one<{n:number}>('select count(*)::int as n from audit_log where actor_id=$1 and action=$2',[owner.id,staffInviteAttemptAction]);
    assert.ok(initial&&initial.n>0&&initial.n<staffInviteAttemptLimit-1);
    const missing={phone:'+79996664999',role:'analyst'};
    for(let i=initial.n;i<staffInviteAttemptLimit-1;i++)
      assert.equal((await api('POST',root+'/invite',owner,missing)).status,400);
    const final=await Promise.all([api('POST',root+'/invite',owner,missing),api('POST',root+'/invite',owner,missing)]);
    assert.deepEqual(final.map(x=>x.status).sort((a,b)=>a-b),[400,429]);
    const attempts=await t.db.query<{target:string|null;data:unknown}>('select target,data from audit_log where actor_id=$1 and action=$2',[owner.id,staffInviteAttemptAction]);
    assert.equal(attempts.length,staffInviteAttemptLimit);
    assert.ok(attempts.every(x=>x.target===null&&JSON.stringify(x.data)==='{}'));
    await t.db.query("update audit_log set created_at=clock_timestamp()-interval '2 hours' where actor_id=$1 and action=$2",[owner.id,staffInviteAttemptAction]);
    assert.equal((await api('POST',root+'/invite',owner,missing)).status,400);
    const ownerRaw=await t.db.one<import('../src/http/router.ts').AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[owner.id]);
    assert.ok(ownerRaw);
    const staleOwner=bindStaffSession(ownerRaw,'Bearer '+owner.token);
    await t.db.query('delete from sessions where token_hash=$1',[staleOwner.sessionHash]);
    await assert.rejects(()=>service.ownerOverview(staleOwner),{status:401});
    await assert.rejects(()=>service.ownerHistory(staleOwner,ia.id),{status:401});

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
    assert.equal((await t.api('GET','/api/platform-staff/cabinet/manage/summary',undefined,a.token)).status,404);
    assert.equal((await t.api('GET','/api/platform-staff/cabinet/manage/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/history',undefined,a.token)).status,404);
  }finally{await t.close();}
});
