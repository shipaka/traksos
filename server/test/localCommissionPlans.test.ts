import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {config} from '../src/config.ts';
import type {AuthUser} from '../src/http/router.ts';
import {LocalCommissionPlans} from '../src/services/localCommissionPlans.ts';
import type {LocalCampaignDraft} from '../src/domain/localCommissionDraft.ts';
test('PG local plans are immutable, separately approved and never active',{timeout:60000},async()=>{
  if(config.sandboxInstance)return;
  const t=await setup();
  const old=config.adminPhones.slice(),phone='+79990000001';
  try{
    if(t.db.driver!=='pg')return;
    config.adminPhones.splice(0,config.adminPhones.length,phone);
    const a=await t.login(phone),u=await t.login('+79996661911');
    const actor:AuthUser={id:a.id,phone,name:null,roles:['admin'],status:'active',owner_id:null};
    const stranger:AuthUser={...actor,id:u.id,phone:'+79996661911',roles:['client']};
    const d:LocalCampaignDraft={service:'tow',region:'lo',zone:'gat',fromMs:Date.now()+2*86400000,
      untilMs:Date.now()+3*86400000,hours:null,workerRateBps:0,reason:'Night recruitment proposal'};
    const api=new LocalCommissionPlans(t.db),key=randomUUID();
    await assert.rejects(api.save(stranger,key,d));
    const first=await api.save(actor,key,d);
    assert.equal(first.state,'draft');assert.equal(first.rateApplied,false);
    assert.equal((await api.save(actor,key,d)).id,first.id);
    await assert.rejects(api.save(actor,key,{...d,workerRateBps:100}));
    await assert.rejects(t.db.query('update local_commission_plans set worker_rate_bps=1 where id=$1',[first.id]));
    const other=await api.save(actor,randomUUID(),d);
    const approved=await api.review(actor,first.id,1,'approve','Reviewed proposal terms');
    assert.equal(approved.state,'approved');assert.equal(approved.activationSupported,false);
    await assert.rejects(api.review(actor,other.id,1,'approve','Conflicting plan review'));
    await assert.rejects(api.review(actor,first.id,1,'stop','Stale revision request'));
    const stopped=await api.review(actor,first.id,2,'stop','Proposal withdrawn');
    assert.equal(stopped.state,'stopped');
    await assert.rejects(api.review(actor,first.id,3,'approve','No historical renewal'));
    await api.review(actor,other.id,1,'approve','Separate plan now reviewed');
    assert.equal((await api.list(actor,1)).items.length,1);
    const global=await t.db.one<{n:number}>('select count(*)::int as n from commission_campaigns where service=$1',['tow']);
    assert.equal(global?.n,0,'local approval does not write global commission');
    await assert.rejects(t.db.query('delete from local_commission_plans where id=$1',[first.id]));
  }finally{config.adminPhones.splice(0,config.adminPhones.length,...old);await t.close();}
});
