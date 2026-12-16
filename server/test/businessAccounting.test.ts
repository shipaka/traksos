import test from 'node:test';
import assert from 'node:assert/strict';
import {matchStatement} from '../src/ops/accountingStatement.ts';
import {setup,ok} from './helpers.ts';

test('station accounting: invite, accept, isolated statement, export and revoke', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001');
    const station=async(phone:string)=>{
      const owner=await t.login(phone,'service');
      const center=ok(await t.api('PUT','/api/base',{name:'Сервис Тест',address:'Шушары, Московское ш., 50',
        lat:59.8,lng:30.38,brands:['DAF'],staff:{electric:'own'},conditions:['parking'],accepts:['quick','long']},owner.token)).center.id;
      ok(await t.api('POST','/api/admin/services/'+center+'/verify',{decision:'approved'},admin.token));
      return {owner,center};
    };
    const a=await station('+79995556677'),b=await station('+79995556678');
    const phone='+79991112233',employee=await t.login(phone),other=await t.login('+79992223344');
    const root='/api/accounting';
    const invite=root+'/station/'+a.center+'/invite';
    const read=(path:string,token=employee.token)=>t.api('GET',path,undefined,token);
    assert.equal((await t.api('POST',invite,{phone},b.owner.token)).status,403);
    ok(await t.api('POST',invite,{phone},a.owner.token));
    assert.equal((await t.api('POST',invite,{phone},a.owner.token)).status,409);
    const grant=ok(await read(root)).grants[0];
    const action=root+'/grants/'+grant.id;
    const report=(center:string,mode='all')=>root+'/station/'+center+'/report?month=2026-12&mode='+mode;
    assert.equal((await read(report(a.center))).status,403);
    assert.equal((await t.api('POST',action+'/accept',{},other.token)).status,403);
    ok(await t.api('POST',action+'/accept',{},employee.token));
    assert.equal((await read(report(b.center))).status,403);
    assert.deepEqual(ok(await read(report(a.center))).rows,[]);
    const id=ok(await t.api('POST','/api/services/'+a.center+'/book',
      {need:'electric',day:'2026-12-01',time:'14:00',arrival:'self'},other.token)).id;
    const advance=async(step:string,payload:unknown)=>ok(await t.api('POST','/api/base/bookings/'+id+'/'+step,payload,a.owner.token));
    await advance('respond',{action:'accept',time:'15:00'});
    await advance('status',{status:'arrived'});
    await advance('ready',{works:['Электрика']});
    await advance('invoice',{amount:1200000});
    await t.db.query("update service_bookings set invoiced_at='2026-12-01 10:00:00+00' where id=$1",[id]);
    for(const method of ['cash','online','other','invoice']){
      await t.db.one<{id:string}>(`insert into service_payment_events
        (booking_id,kind,amount,method,reference,confirmed_by,created_at)
        values ($1,'receipt',10000,$2,$3,$4,'2026-12-01 10:00:00+00') returning id`,[id,method,'proof-'+method,admin.id]);
      if(method==='invoice'){
        assert.equal(ok(await read(report(a.center,'bank'))).rows.length,0);
        const line={channel:'business_account',statementEntry:'bank-entry-1',amountKopecks:10000,
          type:'station',centerId:a.center,eventReference:'proof-invoice',direction:'receipt',settledAt:'2026-12-02T09:00:00Z'};
        await assert.rejects(matchStatement(t.db,[{...line,eventReference:'proof-cash'}],true));
        await assert.rejects(matchStatement(t.db,[line,{...line,amountKopecks:9000}],true));
        assert.equal((await matchStatement(t.db,[line])).added,1);
        assert.equal((await matchStatement(t.db,[line],true)).added,1);
        assert.equal((await matchStatement(t.db,[line],true)).existing,1);
      }
    }
    const all=ok(await read(report(a.center)));
    assert.equal(all.rows.length,5);assert.equal(all.net,'40000');assert.equal(all.bankNet,'10000');
    const bank=ok(await read(report(a.center,'bank')));
    assert.equal(bank.rows.length,1);assert.equal(bank.net,'10000');
    const csv=report(a.center,'bank')+'&output=csv';
    const file=await fetch(t.base+csv,{headers:{authorization:'Bearer '+employee.token}});
    assert.equal(file.status,200);assert.match(file.headers.get('content-type')! ,/text\/csv/);
    const text=await file.text();assert.match(text,/По счёту/);assert.doesNotMatch(text,/Наличные|Онлайн|Прочее/);
    assert.equal((await t.api('POST',action+'/end',{},b.owner.token)).status,403);
    ok(await t.api('POST',action+'/end',{},a.owner.token));
    assert.equal((await read(csv)).status,403);
    assert.equal((await read(report(a.center))).status,403);
    assert.equal((await t.api('POST',action+'/accept',{},employee.token)).status,403);
  }finally{await t.close()}
});

test('fleet setup uses the existing owner membership, no public role',async()=>{
  const t=await setup({fleetStaffPilotEnabled:true});
  try{
    const owner=await t.login('+79991112233');
    await t.db.query("update users set company_name='Тест Автопарк' where id=$1",[owner.id]);
    const start=()=>t.api('POST','/api/accounting/fleet/start',{},owner.token);
    ok(await start());assert.equal((await start()).status,403);
    const scope=ok(await t.api('GET','/api/fleet/staff',undefined,owner.token)).contexts[0];
    assert.equal(scope.role,'owner');
    const path='/api/accounting/fleet/'+scope.organizationId+'/report?month=2026-12&mode=bank';
    assert.equal((await t.api('GET',path,undefined,owner.token)).status,403);
    const phone='+79991112234',accountant=await t.login(phone);
    ok(await t.api('POST','/api/fleet/staff/organizations/'+scope.organizationId+'/invite',{phone,role:'accountant'},owner.token));
    const invite=ok(await t.api('GET','/api/fleet/staff',undefined,accountant.token)).invitations[0];
    ok(await t.api('POST','/api/fleet/staff/invitations/'+invite.id+'/accept',{},accountant.token));
    assert.deepEqual(ok(await t.api('GET',path,undefined,accountant.token)).rows,[]);
  }finally{await t.close()}
});
