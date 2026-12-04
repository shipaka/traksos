import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

const context={screen:'orders',platform:'web',buildSha:'a'.repeat(40),
  capturedAt:'2026-11-30T04:00:00.000Z',category:'network',provenance:'user_reported'};
test('privacy export includes only own validated diagnostic attachments even when intake is off',
  {timeout:60000},async()=>{
    const t=await setup();
    try{
      const a=await t.login('+79996675701'),b=await t.login('+79996675702'),admin=await t.login('+79990000001');
      const open=async(token:string)=>ok(await t.api('POST','/api/support',
        {topic:'Не работает приложение',text:'Synthetic privacy export test'},token));
      const [own,foreign,corrupt]=await Promise.all([open(a.token),open(b.token),open(a.token)]);
      // Synthetic previously stored attachments, while intake remains off.
      const attach=async(id:string,data:unknown)=>t.db.query(
        'update support_tickets set diagnostic_context=$2::jsonb,diagnostic_attached_at=now() where id=$1',
        [id,JSON.stringify(data)]);
      await attach(own.id,context);
      await attach(foreign.id,{...context,buildSha:'b'.repeat(40)});
      await attach(corrupt.id,{...context,token:'private-corrupt-marker'});
      assert.equal((await t.api('GET','/api/support/'+own.id+'/diagnostic',undefined,a.token)).status,404);
      const exp=ok(await t.api('GET','/api/me/export',undefined,a.token));
      assert.equal(exp.supportDiagnostics.length,1);
      assert.equal(exp.supportDiagnostics[0].ticketNumber,own.number);
      assert.deepEqual(exp.supportDiagnostics[0].context,context);
      assert.ok(exp.supportDiagnostics[0].attachedAt);
      assert.deepEqual(exp.exportLimits.supportDiagnostics,
        {available:true,total:2,included:1,limit:500,truncated:false,invalidOmitted:1});
      assert.doesNotMatch(JSON.stringify(exp),/private-corrupt-marker|technical_report_key|b{40}/);
      const other=ok(await t.api('GET','/api/me/export',undefined,b.token));
      assert.equal(other.supportDiagnostics.length,1);
      assert.equal(other.supportDiagnostics[0].ticketNumber,foreign.number);
      const staff=ok(await t.api('GET','/api/me/export',undefined,admin.token));
      assert.deepEqual(staff.supportDiagnostics,[]);
      assert.equal(staff.exportLimits.supportDiagnostics.total,0);
    }finally{await t.close();}
});
