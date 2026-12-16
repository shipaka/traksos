import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {Router,type AuthUser} from '../src/http/router.ts';
import {registerPerformerQualityRoutes} from '../src/http/performerQualityRoutes.ts';

test('quality route handlers enforce role, body, revision and ownership boundaries',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const client=await t.login('+79996674201'),p=await t.login('+79996674202','master'),admin=await t.login('+79990000001');
    const other=await t.login('+79996674203','master');
    const actor=(id:string,roles:string[]):AuthUser=>({id,roles,status:'active',phone:'',name:null,owner_id:null});
    const a=actor(admin.id,['admin']),m=actor(p.id,['master']),o=actor(other.id,['master']);
    const router=new Router();registerPerformerQualityRoutes(router,t.db);
    const invoke=async(method:string,path:string,user:AuthUser|null,body?:unknown,query='')=>{
      const match=router.match(method,path);assert.ok(match);
      return match.route.handler({user,body,params:match.params,query:new URLSearchParams(query)});
    };
    const intake='/api/staff/performer-quality/causes',queue='/api/staff/performer-quality/appeals';
    const order=ok(await t.api('POST','/api/orders',{service:'consult'},client.token)).order.id;
    await t.db.query("update orders set performer_id=$2,status='completed',completed_at=now() where id=$1",[order,p.id]);
    const d=(await t.db.one<{id:string}>(
      "insert into mod_cases(kind,title,opened_by,target_id,order_id,status,decision,decided_at,decided_by) values ('dispute','fixture',$1,$2,$3,'resolved','client',now(),$4) returning id",
      [client.id,p.id,order,admin.id]))!.id;
    const at=(await t.db.one<{at:Date}>('select now() as at'))!.at.getTime();
    const input={sources:[{kind:'dispute',id:d}],occurredAtMs:at,reason:'Investigate fixture dispute'};
    await assert.rejects(invoke('POST',intake,m,input),{status:403});
    await assert.rejects(invoke('POST',intake,a,{...input,actorId:admin.id}),{status:400});
    for(const flag of ['delete_requested_at','admin_preview_until']){
      await t.db.query("update users set "+flag+"=now()+interval '1 hour' where id=$1",[admin.id]);
      await assert.rejects(invoke('POST',intake,a,input),{status:403});
      await assert.rejects(invoke('GET',queue,a),{status:403});
      await t.db.query("update users set "+flag+"=null where id=$1",[admin.id]);
    }
    assert.equal((await t.db.one<{n:string}>('select count(*)::text as n from performer_quality_causes'))!.n,'0');
    const created=await invoke('POST',intake,a,input) as {causeId:string};
    const review=intake+'/'+created.causeId+'/review',appeal='/api/performer/quality/causes/'+created.causeId+'/appeal';
    const decision={expectedRevision:1,state:'confirmed',severity:'serious',performerAtFault:true,reason:'Verified synthetic finding'};
    await assert.rejects(invoke('POST',review,a,{...decision,performerAtFault:'true'}),{status:400});
    for(const flag of ['delete_requested_at','admin_preview_until']){
      await t.db.query("update users set "+flag+"=now()+interval '1 hour' where id=$1",[admin.id]);
      await assert.rejects(invoke('POST',review,a,decision),{status:403});
      await t.db.query("update users set "+flag+"=null where id=$1",[admin.id]);
    }
    assert.equal((await t.db.one<{n:number}>('select max(revision) as n from performer_quality_revisions where cause_id=$1',[created.causeId]))!.n,1);
    await invoke('POST',review,a,decision);
    const detail='/api/performer/quality/causes/'+created.causeId;
    await assert.rejects(invoke('GET',detail,o),{status:404});
    await assert.rejects(invoke('GET',detail,null),{status:403});
    await assert.rejects(invoke('GET',detail,m,undefined,'limit=1&limit=2'),{status:400});
    await assert.rejects(invoke('GET',detail,m,undefined,'beforeRevision=2147483648'),{status:400});
    const confirmed=await invoke('GET',detail,m) as any;
    assert.equal(confirmed.current.state,'confirmed');
    assert.equal(confirmed.current.severity,'serious');
    assert.equal(confirmed.appealMayBeAvailable,true);
    assert.equal(confirmed.explanationAvailable,false);
    assert.ok(!JSON.stringify(confirmed).includes(decision.reason));
    assert.ok(!JSON.stringify(confirmed).includes(admin.id));
    assert.ok(!JSON.stringify(confirmed).includes(d));
    const objection={expectedRevision:2,reason:'Contest synthetic finding'};
    for(const flag of ['delete_requested_at','admin_preview_until']){
      await t.db.query("update users set "+flag+"=now()+interval '1 hour' where id=$1",[p.id]);
      await assert.rejects(invoke('GET',detail,m),{status:403});
      await assert.rejects(invoke('POST',appeal,m,objection),{status:403});
      await t.db.query("update users set "+flag+"=null where id=$1",[p.id]);
    }
    assert.equal((await t.db.one<{n:number}>('select max(revision) as n from performer_quality_revisions where cause_id=$1',[created.causeId]))!.n,2);
    await assert.rejects(invoke('POST',appeal,o,objection),{status:404});
    await assert.rejects(invoke('POST',appeal,m,objection,'force=true'),{status:400});
    await invoke('POST',appeal,m,objection);
    const first=await invoke('GET',detail,m,undefined,'limit=1') as any;
    assert.equal(first.current.state,'appealed');
    assert.equal(first.appealMayBeAvailable,false);
    assert.equal(first.history[0].ownAppealReason,objection.reason);
    assert.equal(first.nextBeforeRevision,3);
    const second=await invoke('GET',detail,m,undefined,'limit=2&beforeRevision=3') as any;
    assert.deepEqual(second.history.map((x:any)=>x.revision),[2,1]);
    assert.equal(second.current.revision,3);
    assert.equal(second.nextBeforeRevision,null);
    assert.ok(!JSON.stringify(second).includes(input.reason));
    assert.ok(!JSON.stringify(second).includes(decision.reason));
    await assert.rejects(invoke('GET',queue,null),{status:403});
    await assert.rejects(invoke('GET',queue,a,undefined,'limit=1&limit=2'),{status:400});
    for(const recordedAt of ['2026-02-29T00:00:00.123456Z','2026-04-31T00:00:00.123456Z','2026-12-16T24:00:00.000000Z','0000-01-01T00:00:00.000000Z']){
      const cursor=new URLSearchParams({afterRecordedAt:recordedAt,afterCauseId:created.causeId});
      await assert.rejects(invoke('GET',queue,a,undefined,cursor.toString()),{status:400});
    }
    const leapCursor=new URLSearchParams({afterRecordedAt:'2024-02-29T23:59:59.123456Z',afterCauseId:created.causeId});
    const leapPage=await invoke('GET',queue,a,undefined,leapCursor.toString()) as {items:{causeId:string}[]};
    assert.deepEqual(leapPage.items.map(x=>x.causeId),[created.causeId]);
    const page=await invoke('GET',queue,a) as {items:{causeId:string}[]};
    assert.deepEqual(page.items.map(x=>x.causeId),[created.causeId]);
    await t.db.query("update users set roles='{client}'::text[] where id=$1",[admin.id]);
    await assert.rejects(invoke('GET',queue,a),{status:403});
  }finally{await t.close();}
});
