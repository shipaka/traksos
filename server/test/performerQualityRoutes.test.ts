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
    const created=await invoke('POST',intake,a,input) as {causeId:string};
    const review=intake+'/'+created.causeId+'/review',appeal='/api/performer/quality/causes/'+created.causeId+'/appeal';
    const decision={expectedRevision:1,state:'confirmed',severity:'serious',performerAtFault:true,reason:'Verified synthetic finding'};
    await assert.rejects(invoke('POST',review,a,{...decision,performerAtFault:'true'}),{status:400});
    await invoke('POST',review,a,decision);
    const objection={expectedRevision:2,reason:'Contest synthetic finding'};
    await assert.rejects(invoke('POST',appeal,o,objection),{status:404});
    await assert.rejects(invoke('POST',appeal,m,objection,'force=true'),{status:400});
    await invoke('POST',appeal,m,objection);
    await assert.rejects(invoke('GET',queue,null),{status:403});
    await assert.rejects(invoke('GET',queue,a,undefined,'limit=1&limit=2'),{status:400});
    const page=await invoke('GET',queue,a) as {items:{causeId:string}[]};
    assert.deepEqual(page.items.map(x=>x.causeId),[created.causeId]);
    await t.db.query("update users set roles='{client}'::text[] where id=$1",[admin.id]);
    await assert.rejects(invoke('GET',queue,a),{status:403});
  }finally{await t.close();}
});
