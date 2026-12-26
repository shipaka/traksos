import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {OrdersService} from '../src/services/orders.ts';
import type {SettingsService} from '../src/services/settings.ts';
import type {Notifier} from '../src/services/notify.ts';

// Deterministic two-tab owner decision on the real service implementation.
// A memory-only DB fixture models the compare-and-set UPDATE and returns zero
// rows to the loser; no order dispatch, network, payment or SMS is performed.
const actor=(id:string,roles:string[],owner_id:string|null=null):AuthUser=>({id,roles,owner_id,phone:'fixture',name:null,status:'active'});
const owner=actor('owner-fixture',['client']);
const driver=actor('driver-fixture',['driver'],owner.id);
const foreign=actor('foreign-fixture',['client']);
function fixture(winner:'searching'|'cancelled'){
 const order={id:'order-fixture',client_id:owner.id,created_by:driver.id,status:'awaiting_owner',number:1};
 let reads=0,launches=0,releaseReads!:()=>void,releaseWinner!:()=>void;
 const bothRead=new Promise<void>(r=>releaseReads=r),committed=new Promise<void>(r=>releaseWinner=r);
 const events:string[]=[],notices:{ids:string[];status:string}[]=[],messages:string[]=[],updates:string[]=[];
 const update=async(status:'searching'|'cancelled',sql:string,params:unknown[])=>{
  assert.match(sql,/where id=\$1.*status='awaiting_owner'/s);
  assert.equal(params[0],order.id);
  if(status!==winner)await committed;
  updates.push(status);
  if(order.status!=='awaiting_owner')return null;
  // Rejection also checks the owner in the conditional UPDATE, not just
  // the earlier read. The legacy query branch is retained for baseline.
  if(sql.includes('client_id=$3')&&params[2]!==order.client_id)return null;
  order.status=status;releaseWinner();return {...order};
 };
 const db={one:async(sql:string,params:unknown[])=>{
  if(sql.startsWith('select * from orders where id=$1 and client_id=$2')){
   if(params[1]!==order.client_id)return null;
   const snapshot={...order};if(++reads===2)releaseReads();await bothRead;return snapshot;
  }
  if(sql.startsWith("update orders set status='searching'"))return update('searching',sql,params);
  if(sql.startsWith("update orders set status='cancelled'")){
   assert.match(sql,/client_id=\$3/);assert.match(sql,/returning/i);
   return update('cancelled',sql,params);
  }
  if(sql.includes('select 1 as ok from orders order_row'))return {ok:1};
  throw Error('Unexpected read: '+sql);
 },query:async(sql:string,params:unknown[])=>{
  if(sql.startsWith("update orders set status='cancelled'")){await update('cancelled',sql,params);return [];}
  if(sql.startsWith('insert into order_events')){events.push(String(params[2]));return [];}
  throw Error('Unexpected write: '+sql);
 }};
 const notifier={notify:async(ids:string[],event:{status:string})=>{notices.push({ids,status:event.status});}};
 const svc=new OrdersService(db as unknown as Db,{} as SettingsService,notifier as unknown as Notifier,()=>new Date(0));
 svc.systemMessage=async(_id,text)=>{messages.push(text);};
 svc.launch=async()=>{launches++;return {order:await svc.view(owner,order.id),confirmationUrl:null};};
 svc.view=(async()=>({...order})) as unknown as typeof svc.view;
 return {svc,order,events,notices,messages,updates,launches:()=>launches};
}
const fulfilled=(r:PromiseSettledResult<unknown>)=>assert.equal(r.status,'fulfilled');
function lost(r:PromiseSettledResult<unknown>){assert.equal(r.status,'rejected');if(r.status==='rejected')assert.equal(r.reason.status,409);}

test('current fleet owner approval wins; stale reject fails without cancelling, chat or notifying',async()=>{
 const f=fixture('searching');
 await assert.rejects(f.svc.ownerDecision(driver,f.order.id,false),{status:404});
 await assert.rejects(f.svc.ownerDecision(foreign,f.order.id,true),{status:404});
 const [yes,no]=await Promise.allSettled([f.svc.ownerDecision(owner,f.order.id,true),f.svc.ownerDecision(owner,f.order.id,false,'Старая вкладка')]);
 fulfilled(yes);lost(no);assert.equal(f.order.status,'searching');
 assert.deepEqual(f.events,['owner_approved']);assert.deepEqual(f.notices,[{ids:[driver.id],status:'searching'}]);
 assert.deepEqual(f.messages,[]);assert.equal(f.launches(),1);
});
test('winning owner reject cancels once, losing approve cannot dispatch',async()=>{
 const f=fixture('cancelled');
 const [no,yes]=await Promise.allSettled([f.svc.ownerDecision(owner,f.order.id,false,'На базу'),f.svc.ownerDecision(owner,f.order.id,true)]);
 fulfilled(no);lost(yes);assert.equal(f.order.status,'cancelled');
 assert.deepEqual(f.events,['owner_rejected']);assert.deepEqual(f.notices,[{ids:[driver.id],status:'cancelled'}]);
 assert.deepEqual(f.messages,['Владелец отклонил заказ: На базу']);assert.equal(f.launches(),0);
});
test('duplicate rejects produce one decision, event, chat and notification',async()=>{
 const f=fixture('cancelled');
 const results=await Promise.allSettled([f.svc.ownerDecision(owner,f.order.id,false,'Отказ'),f.svc.ownerDecision(owner,f.order.id,false,'Отказ')]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);lost(results.find(x=>x.status==='rejected')!);
 assert.equal(f.order.status,'cancelled');assert.deepEqual(f.events,['owner_rejected']);
 assert.deepEqual(f.notices,[{ids:[driver.id],status:'cancelled'}]);assert.deepEqual(f.messages,['Владелец отклонил заказ: Отказ']);assert.equal(f.launches(),0);
});
