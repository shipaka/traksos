import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup} from './helpers.ts';
import type {AuthUser} from '../src/http/router.ts';
import {readOwnerOperationalSources} from '../src/services/ownerAttentionDisputes.ts';
import {projectTechnicalAttention} from '../src/services/ownerAttentionExtraSources.ts';
const id='11111111-1111-4111-8111-111111111111';
test('technical alert source excludes stale, unknown, future or recovered evidence',()=>{
  const base={id,severity:'critical' as const,telemetry:'available',observed_ms:'900',evaluated_ms:'950'};
  const r=projectTechnicalAttention([base],1000,200);
  assert.equal(r.records[0].priority,'critical');
  assert.equal(r.records[0].dueAt,null);
  assert.equal(r.coverage,'partial');
  for(const row of [{...base,telemetry:'unknown'},{...base,observed_ms:'100'},
    {...base,evaluated_ms:'1001'},{...base,severity:null}]){
    assert.equal(projectTechnicalAttention([row],1000,200).records.length,0);
  }
  assert.equal(projectTechnicalAttention([base],1000,0).coverage,'unavailable');
});
test('payout source distinguishes explicit failures from routine processing and deduplicates audit markers',{timeout:60000},async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001'),client=await t.login('+79991117771'),worker=await t.login('+79991117772','master');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const outsider=(await t.db.one<AuthUser>('select * from users where id=$1',[client.id]))!;
    async function payout(status:string){
      const o=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,performer_id,service,zone_id,status) values($1,$1,$2,'electric','spb','completed') returning id",[client.id,worker.id]))!;
      return (await t.db.one<{id:string}>("insert into payouts(order_id,performer_id,amount,commission,provider,status) values($1,$2,10000,0,'mock',$3) returning id",[o.id,worker.id,status]))!.id;
    }
    const failed=await payout('failed'),unknown=await payout('processing'),ordinary=await payout('processing'),paid=await payout('paid');
    await payout('pending');
    for(const target of [unknown,unknown,paid])await t.db.query("insert into audit_log(action,target,data) values('payout.unknown_status',$1,$2)",[target,{privatePayload:'never-project'}]);
    const options={includePayoutReview:true,includeIncidentReview:true,technicalMaxAgeMs:1000};
    const out=await readOwnerOperationalSources(t.db,actor,options);
    const signals=out.items.filter(x=>x.source==='payout_reconciliation');
    assert.deepEqual(signals.map(x=>x.id).sort(),[failed,unknown].sort());
    assert.ok(signals.every(x=>x.dueAt===null));
    assert.equal(out.sources.find(x=>x.source==='payout_reconciliation')?.coverage,'partial');
    assert.equal(JSON.stringify(out).includes('never-project'),false);
    assert.equal((await t.db.one<{status:string}>('select status from payouts where id=$1',[ordinary]))?.status,'processing');
    assert.equal((await readOwnerOperationalSources(t.db,actor)).sources.find(x=>x.source==='payout_reconciliation')?.observed,null);
    await assert.rejects(readOwnerOperationalSources(t.db,outsider,options),{status:403});
  }finally{await t.close();}
});
test('missing optional monitoring tables are unavailable and never treated as empty healthy sources',async()=>{
  const t=await setup();
  try{
    if(t.db.driver!=='pg')return;
    const admin=await t.login('+79990000001');
    const actor=(await t.db.one<AuthUser>('select * from users where id=$1',[admin.id]))!;
    const present=await t.db.one<{incident:boolean;technical:boolean}>("select to_regclass('public.incident_operations') is not null as incident,to_regclass('public.technical_alert_state') is not null as technical");
    const result=await readOwnerOperationalSources(t.db,actor,{includeIncidentReview:true,technicalMaxAgeMs:1000});
    if(!present?.incident)assert.equal(result.sources.find(x=>x.source==='manual_intervention')?.observed,null);
    if(!present?.technical)assert.equal(result.sources.find(x=>x.source==='technical_risk')?.observed,null);
  }finally{await t.close();}
});
