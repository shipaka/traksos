import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup} from './helpers.ts';
import {Router, type AuthUser} from '../src/http/router.ts';
import {registerPerformerExpenseRoutes} from '../src/http/performerExpenseRoutes.ts';

test('private expense registrar is default off; explicit routes preserve scope, history and idempotency', {timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664511','master'),b=await t.login('+79996664512','tow');
    const customer=await t.login('+79996664513');
    const actor=(id:string,role:string):AuthUser=>({id,roles:[role],status:'active',phone:'',name:null,owner_id:null});
    const ua=actor(a.id,'master'),ub=actor(b.id,'tow'),uc=actor(customer.id,'client');
    const route='/api/performer/expenses';
    const disabled=new Router();registerPerformerExpenseRoutes(disabled,t.db);
    assert.equal(disabled.match('GET',route),null);
    const router=new Router();registerPerformerExpenseRoutes(router,t.db,true);
    const invoke=async(method:string,path:string,user:AuthUser,body?:unknown,query='')=>{
      const match=router.match(method,path);assert.ok(match);
      assert.deepEqual(match.route.auth,['master','tow']);
      // Direct router-handler regression. Real HTTP auth middleware and app
      // composition are deliberately not mounted in this opt-in stage.
      return match.route.handler({user,body,params:match.params,query:new URLSearchParams(query)});
    };
    const dates=(await t.db.one<{today:string;tomorrow:string}>(`select
      (now() at time zone 'Europe/Moscow')::date::text as today,
      ((now() at time zone 'Europe/Moscow')::date+1)::text as tomorrow`))!;
    const p='fromDate='+dates.today+'&untilDate='+dates.tomorrow;
    const input={requestId:randomUUID(),spentOn:dates.today,category:'fuel',amountMinor:1250};
    const original=await invoke('POST',route,ua,input);
    assert.equal(original.amountMinor,1250);
    assert.equal(original.requestId,undefined);
    assert.equal((await invoke('POST',route,ua,input)).id,original.id);
    await assert.rejects(()=>invoke('POST',route,ua,{...input,performerId:b.id}));
    await assert.rejects(()=>invoke('POST',route,ua,input,'performerId='+b.id));
    await assert.rejects(()=>invoke('POST',route,ua,{...input,amountMinor:1251}));
    await assert.rejects(()=>invoke('POST',route+'/'+original.id+'/void',ub,{}));
    await assert.rejects(()=>invoke('POST',route,uc,input));
    const replacement=await invoke('POST',route+'/'+original.id+'/correct',ua,
      {...input,requestId:randomUUID(),category:'materials',amountMinor:2000});
    assert.equal(replacement.replacesExpenseId,original.id);
    const first=await invoke('GET',route,ua,undefined,p+'&limit=1');
    assert.equal(first.items.length,1);assert.ok(first.next);
    const second=await invoke('GET',route,ua,undefined,p+'&limit=1&afterDate='+first.next.spentOn+'&afterId='+first.next.id);
    assert.equal(second.items.length,1);assert.equal(second.next,null);
    const rows: {id:string;replaced:boolean;voided:boolean;requestId?:string}[]=[...first.items,...second.items];
    assert.deepEqual(new Set(rows.map(x=>x.id)),new Set([original.id,replacement.id]));
    assert.equal(rows.find(x=>x.id===original.id)!.replaced,true);
    assert.equal(rows.find(x=>x.id===original.id)!.voided,true);
    assert.ok(rows.every(x=>x.requestId===undefined));
    assert.deepEqual((await invoke('GET',route,ub,undefined,p)).items,[]);
    const aggregate=await invoke('GET',route+'/period',ua,undefined,p);
    assert.equal(aggregate.totalMinor,'2000');assert.equal(aggregate.complete,false);
    await assert.rejects(()=>invoke('GET',route,ua,undefined,p+'&afterDate='+dates.today));
    await assert.rejects(()=>invoke('GET',route,ua,undefined,p+'&limit=51'));
    await assert.rejects(()=>invoke('GET',route,ua,undefined,p+'&fromDate='+dates.today));
    await invoke('POST',route+'/'+replacement.id+'/void',ua,{});
    assert.equal((await invoke('GET',route+'/period',ua,undefined,p)).totalMinor,null);
    await t.db.query("update users set status='blocked' where id=$1",[a.id]);
    await assert.rejects(()=>invoke('GET',route,ua,undefined,p));
    await assert.rejects(()=>invoke('POST',route,ua,input));
    assert.equal((await t.db.one<{n:string}>("select count(*)::text as n from ledger_entries where performer_id=$1",[a.id]))!.n,'0');
  }finally{await t.close();}
});
