import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {createSupportTechnicalReport} from '../src/services/supportTechnicalReport.ts';
import type {AuthUser,HttpError} from '../src/http/router.ts';

test('standalone technical retry is owner scoped and ticket/message/inbox are atomic',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996675401'),b=await t.login('+79996675402'),admin=await t.login('+79990000001');
    const actor=async(id:string)=>(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[id]))!;
    const owner=await actor(a.id),other=await actor(b.id);
    let deliveries=0;
    const send=(u:AuthUser,input:unknown)=>createSupportTechnicalReport(t.db,u,input,t.clock.now,
      async()=>[admin.id,admin.id],async()=>{deliveries++;throw new Error('synthetic push failure');});
    const input={reportKey:randomUUID(),text:'Synthetic technical problem'};
    const res=await Promise.all([send(owner,input),send(owner,input)]);
    assert.equal(res[0].id,res[1].id);
    assert.equal(res.filter(x=>x.replayed).length,1);
    assert.equal(deliveries,1);
    const id=res[0].id;
    assert.equal(ok(await t.api('GET','/api/support/'+id,undefined,a.token)).messages.length,1);
    assert.equal((await t.db.one<{n:number}>(`select count(*)::int n from notifications
      where user_id=$1 and kind='support' and data->>'ticketId'=$2`,[admin.id,id]))?.n,1);
    await assert.rejects(()=>send(owner,{...input,text:'Different issue'}),(e:HttpError)=>e.status===409);
    assert.notEqual((await send(other,input)).id,id);
    ok(await t.api('POST','/api/support/'+id+'/close',{},a.token));
    assert.deepEqual(await send(owner,input),{id,replayed:true});
    const fail={reportKey:randomUUID(),text:'Synthetic transaction failure'};
    await assert.rejects(()=>createSupportTechnicalReport(t.db,owner,fail,t.clock.now,
      async()=>{throw new Error('synthetic intake failure');},async()=>{}));
    assert.equal(await t.db.one('select id from support_tickets where user_id=$1 and technical_report_key=$2',[a.id,fail.reportKey]),null);
    await t.db.query('update users set delete_requested_at=now() where id=$1',[a.id]);
    await assert.rejects(()=>send(owner,input),(e:HttpError)=>e.status===403);
  }finally{await t.close();}
});
