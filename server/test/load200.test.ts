// Isolated, reproducible HTTP + PostgreSQL stress/integrity scenario.
// 200 valid active sessions, no SMS, no external providers, no production URLs.
// Tests real request authorization, order/support concurrency and financial consistency.
import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {mkdir,writeFile} from 'node:fs/promises';
// Staff access must be configured BEFORE the application config module loads.
const staffPhone='+79994000197';
process.env.ADMIN_PHONES='+79990000001';
process.env.MODERATOR_PHONES=staffPhone;
const {sha256}=await import('../src/util.ts');
const {setup,ok}=await import('./helpers.ts');
type Account={id:string;phone:string;token:string;role:string};
type ApiResult={status:number;body:any};

const COUNTS={client:100,master:45,tow:25,service:15,insurer:12,moderator:1,driver:1,admin:1};
const allAccounts:Account[]=[];
let t:Awaited<ReturnType<typeof setup>>;
let admin:Account;
let moderator:Account;
const runs:{phase:string;count:number;success:number;clientErrors:number;serverErrors:number;p50Ms:number;p95Ms:number;p99Ms:number;maxMs:number;elapsedMs:number}[]=[];
const recordedErrors:{phase:string;role:string;status:number;message:string}[]=[];

function roleAt(index:number):string{
 if(index<100)return 'client';
 if(index<145)return 'master';
 if(index<170)return 'tow';
 if(index<185)return 'service';
 if(index<197)return 'insurer';
 if(index===197)return 'moderator';
 return 'driver';
}
function quantile(values:number[],q:number):number{
 const sorted=[...values].sort((a,b)=>a-b);
 return sorted.length?Math.round(sorted[Math.min(sorted.length-1,Math.floor((sorted.length-1)*q))]):0;
}
function track(phase:string,results:{value:ApiResult;ms:number;role:string}[],elapsedMs:number){
 const durations=results.map(x=>x.ms);
 const errors=results.filter(x=>x.value.status>=500);
 for(const x of results)if(x.value.status>=400)
   recordedErrors.push({phase,role:x.role,status:x.value.status,message:String(x.value.body?.error??'').slice(0,100)});
 const sample={
   phase,count:results.length,success:results.filter(x=>x.value.status>=200&&x.value.status<300).length,
   clientErrors:results.filter(x=>x.value.status>=400&&x.value.status<500).length,serverErrors:errors.length,
   p50Ms:quantile(durations,.5),p95Ms:quantile(durations,.95),p99Ms:quantile(durations,.99),
   maxMs:Math.ceil(Math.max(0,...durations)),elapsedMs:Math.ceil(elapsedMs),
 };
 runs.push(sample);
 assert.equal(errors.length,0,phase+': server errors '+JSON.stringify(errors.slice(0,4).map(x=>x.value.body)));
 return sample;
}
async function burst(phase:string,requests:{who:Account;method:string;path:string;body?:unknown}[]){
 const start=performance.now();
 // All HTTP requests are launched together. PostgreSQL has its real pool limit.
 const result=await Promise.all(requests.map(async req=>{
   const began=performance.now();
   const value=await t.api(req.method,req.path,req.body,req.who.token);
   return {value,role:req.who.role,ms:performance.now()-began};
 }));
 track(phase,result,performance.now()-start);
 return result.map(x=>x.value);
}
function account(role:string,index=0):Account{
 const a=allAccounts.filter(x=>x.role===role)[index];
 if(!a)throw Error('No account for '+role+' '+index);
 return a;
}

before(async()=>{
 t=await setup();
 const logged=await t.login('+79990000001');
 admin={...logged,phone:'+79990000001',role:'admin'};
 allAccounts.push(admin);
 // One bulk database fixture creates 199 DISTINCT realistic active sessions
 // without simulating a 200-SMS registration campaign.
 const entries=Array.from({length:199},(_,i)=>({
   phone:'+79994'+String(i).padStart(6,'0'),name:'Test '+roleAt(i)+' '+i,role:roleAt(i),
 }));
 assert.equal(entries[197].phone,staffPhone);
 const params:unknown[]=[];
 const values=entries.map((x,i)=>{
   params.push(x.phone,x.name,[x.role]);
   return '('+(i*3+1===0?'':('$'+(i*3+1)+',$'+(i*3+2)+',$'+(i*3+3)+'::text[]'))+')';
 }).join(',');
 const rows=await t.db.query<{id:string;phone:string}>(
   'insert into users(phone,name,roles) values '+values+' returning id,phone',params);
 const idByPhone=new Map(rows.map(x=>[x.phone,x.id]));
 const sessionParams:unknown[]=[];
 const tuples=entries.map((x,i)=>{
   const token=randomBytes(32).toString('base64url');
   allAccounts.push({id:idByPhone.get(x.phone)!,phone:x.phone,token,role:x.role});
   sessionParams.push(sha256(token),idByPhone.get(x.phone));
   return '($'+(i*2+1)+',$'+(i*2+2)+",now()+interval '30 days')";
 });
 await t.db.query('insert into sessions(token_hash,user_id,expires_at) values '+tuples.join(','),sessionParams);
 // 70 verified on-line specialists with distinct logins, realistic dispatch.
 await t.db.query(
   "insert into performer_profiles(user_id,kind,specialties,brands,verification,line_status,lat,lng) "+
   "select id,case when 'tow'=any(roles) then 'tow' else 'master' end, "+
   "case when 'tow'=any(roles) then array['tow']::text[] else array['electric','diag']::text[] end, "+
   "'{\"Scania\":\"good\",\"DAF\":\"good\"}'::jsonb,'approved','online',59.94,30.34 "+
   "from users where 'master'=any(roles) or 'tow'=any(roles)",
 );
 moderator=account('moderator');
 assert.equal(allAccounts.length,200);
 assert.deepEqual(Object.fromEntries(Object.keys(COUNTS).map(role=>[role,allAccounts.filter(a=>a.role===role).length])),COUNTS);
});

after(async()=>{
 if(t){
   try{
     const report={date:'2026-11-14',environment:'isolated CI PostgreSQL, not production',
       activeSessions:200,roleCounts:COUNTS,dbPoolConnections:10,runs,
       handledClientErrors:recordedErrors.slice(0,80)};
     await mkdir('e2e/shots',{recursive:true});
     await writeFile('e2e/shots/load-200-integrity.json',JSON.stringify(report,null,2));
     console.log('200-active-users performance/integrity report: '+JSON.stringify({counts:COUNTS,runs},null,2));
   }finally{await t.close();}
 }
});

test('200 simultaneous authenticated users: two waves of real role-specific HTTP requests', {timeout:180_000},async()=>{
 const me=await burst('200 concurrent GET /api/me',allAccounts.map(who=>({who,method:'GET',path:'/api/me'})));
 assert.ok(me.every(x=>x.status===200),'each valid test session must load its own user');
 for(let i=0;i<allAccounts.length;i++)
   assert.equal(me[i].body.id,allAccounts[i].id,'never return another user profile');
 const route:Record<string,string>={
   client:'/api/orders?as=client',
   driver:'/api/orders?as=client',
   master:'/api/performer/incoming',
   tow:'/api/performer/incoming',
   service:'/api/base',
   insurer:'/api/insurer/requests',
   moderator:'/api/mod/cases',
   admin:'/api/admin/stats?days=30',
 };
 const dashboard=await burst('200 concurrent role dashboards',
   allAccounts.map(who=>({who,method:'GET',path:route[who.role]})));
 assert.ok(dashboard.every(x=>x.status===200),
   'role-specific dashboard returned unexpected HTTP status '+JSON.stringify(dashboard.filter(x=>x.status!==200).slice(0,6)));
 assert.equal((await t.api('GET','/api/admin/stats',undefined,account('client').token)).status,403);
 assert.equal((await t.api('GET','/api/orders?as=client',undefined,account('insurer').token)).status,403);
 assert.equal((await t.api('GET','/api/mod/cases',undefined,account('client').token)).status,403);
});

test('200 users interact: concurrent orders, support, role visibility and balanced ledger', {timeout:180_000},async()=>{
 const clients=allAccounts.filter(x=>x.role==='client');
 const creators=clients.slice(0,24);
 const orders=await burst('24 concurrent incident creations',creators.map((who,i)=>({
   who,method:'POST',path:'/api/orders',body:{
     service:i%5===0?'tow':'electric',zoneId:'spb',brand:'Scania',lat:59.94,lng:30.34,
     address:'Тестовая стоянка Санкт-Петербург',description:'Стресс-тест заявки '+i,
     paymentMethod:'cash',
     ...(i%5===0?{destination:'Тестовое СТО',cargo:'tractor',loaded:'empty'}:{}),
   },
 })));
 assert.ok(orders.every(x=>x.status===200),'order creation must complete without conflicts between different clients');
 const ids=orders.map(x=>x.body.order.id as string);
 assert.equal(new Set(ids).size,24,'orders must have unique IDs');
 const tickets=await burst('20 concurrent customer support messages',clients.slice(0,20).map((who,i)=>({
   who,method:'POST',path:'/api/support',body:{
     topic:i%4===0?'Не согласен с суммой':'Мастер не приехал',
     text:'Тестовая проверка поддержки, обращение номер '+i,
     orderId:ids[i],
   },
 })));
 assert.ok(tickets.every(x=>x.status===200),'each customer opens a visible support case');
 const idTickets=tickets.map(x=>x.body.id);
 const supportAdmin=ok(await t.api('GET','/api/admin/support',undefined,admin.token));
 const supportModerator=ok(await t.api('GET','/api/admin/support',undefined,moderator.token));
 for(const id of idTickets){
   assert.ok(supportAdmin.some((x:any)=>x.id===id),'missing support ticket in admin cabinet');
   assert.ok(supportModerator.some((x:any)=>x.id===id),'missing support ticket in moderator cabinet');
 }
 const stats=ok(await t.api('GET','/api/admin/stats?days=30',undefined,admin.token));
 const dbOrders=(await t.db.one<{count:number}>('select count(*)::int as count from orders'))!.count;
 assert.equal(stats.totals.created,dbOrders,'admin order counter differs from PostgreSQL');
 assert.equal(stats.incidents.total,dbOrders,'one case without continuation counts once');
 for(let i=0;i<24;i++){
   const card=ok(await t.api('GET','/api/orders/'+ids[i],undefined,creators[i].token));
   assert.equal(card.id,ids[i]);
   assert.equal((await t.api('GET','/api/orders/'+ids[i],undefined,clients[(i+1)%100].token)).status,403);
 }
 const ledger=await t.db.query(
   'select order_id,sum(amount)::bigint as balance from ledger_entries where order_id is not null group by order_id having sum(amount)<>0');
 assert.deepEqual(ledger,[],'ledger debits and credits must balance for all orders');
 const sessions=(await t.db.one<{count:number}>('select count(*)::int as count from sessions'))!.count;
 assert.equal(sessions,200);
});

test('concurrent duplicate support notifications do not create multiple tickets for one order', {timeout:120_000},async()=>{
 const client=account('client',80);
 const order=ok(await t.api('POST','/api/orders',
   {service:'electric',zoneId:'spb',brand:'DAF',paymentMethod:'cash'},client.token)).order;
 const requests=Array.from({length:12},(_,i)=>({who:client,method:'POST',path:'/api/support',
   body:{topic:'Мастер не приехал',text:'Повторное нажатие обращения в поддержку '+i,orderId:order.id}}));
 const replies=await burst('12 concurrent support retries for one order',requests);
 assert.ok(replies.every(x=>x.status===200));
 assert.equal(new Set(replies.map(x=>x.body.id)).size,1,
   'idempotent support flow must not create multiple tickets for the same client and order');
 const saved=await t.db.query('select id from support_tickets where user_id=$1 and order_id=$2 and status=$3',
   [client.id,order.id,'open']);
 assert.equal(saved.length,1,'exactly one open ticket per customer and order');
 const messages=await t.db.one<{total:number}>('select count(*)::int as total from support_messages where ticket_id=$1',[saved[0].id]);
 assert.equal(messages?.total,12,'all 12 messages must be preserved in the one conversation');
});


test('one cash settlement and 12-way SOS continuation race reconcile across client, master and admin', {timeout:180_000},async()=>{
 const customer=account('client',72);
 const order=ok(await t.api('POST','/api/orders',{
   service:'electric',zoneId:'spb',brand:'Scania',
   address:'Тестовая парковка Санкт-Петербург',paymentMethod:'cash',
   description:'Электрика не работает, нужна помощь',
 },customer.token)).order;
 const id=order.id as string;
 // Dispatch ranks 45 otherwise equivalent masters and invites a subset.
 // Pick a real invited fixture account instead of assuming index zero wins
 // the tie; do not insert invitations or relax the API authorization.
 const invitations=await t.db.query<{performer_id:string}>(
   "select performer_id from order_dispatch where order_id=$1 and status='bidding'",[id]);
 const invited=new Set(invitations.map(x=>x.performer_id));
 const worker=allAccounts.find(x=>x.role==='master'&&invited.has(x.id));
 assert.ok(worker,'at least one verified fixture master must receive an actual dispatch invitation');
 const notInvited=allAccounts.find(x=>x.role==='master'&&!invited.has(x.id));
 if(notInvited)assert.equal((await t.api('POST','/api/orders/'+id+'/offers',{},notInvited.token)).status,403);
 const bid=ok(await t.api('POST','/api/orders/'+id+'/offers',{},worker.token));
 assert.ok(bid);
 const offers=ok(await t.api('GET','/api/orders/'+id+'/offers',undefined,customer.token));
 const own=offers.offers.find((x:any)=>x.performer_id===worker.id);
 assert.ok(own,'eligible verified master offer is visible to customer');
 ok(await t.api('POST','/api/orders/'+id+'/offers/'+own.id+'/choose',{},customer.token));
 ok(await t.api('POST','/api/orders/'+id+'/step',{action:'depart'},worker.token));
 ok(await t.api('POST','/api/orders/'+id+'/step',{action:'arrive'},worker.token));
 ok(await t.api('POST','/api/orders/'+id+'/amount',{
   result:'cause_found',note:'На дороге заменить генератор невозможно, нужен эвакуатор',
   extras:[{name:'Диагностика проводки',amount:150000}],
 },worker.token));
 const total=ok(await t.api('GET','/api/orders/'+id,undefined,customer.token)).money.total;
 const confirms=await burst('12 simultaneous cash confirmations of same invoice',
   Array.from({length:12},()=>({who:customer,method:'POST',path:'/api/orders/'+id+'/confirm',body:{total}})));
 assert.equal(confirms.filter(x=>x.status===200).length,1,'the same cash bill must be committed once');
 assert.ok(confirms.every(x=>[200,409].includes(x.status)),'concurrent loser must receive a clean conflict');
 const confirmed=ok(await t.api('GET','/api/orders/'+id,undefined,customer.token));
 assert.equal(confirmed.status,'completed');
 assert.equal(confirmed.money.total,total);
 const workerView=ok(await t.api('GET','/api/orders/'+id,undefined,worker.token));
 assert.equal(workerView.money.total,confirmed.money.amount,'master sees price before customer fee');
 assert.equal(workerView.money.clientFee,undefined,'customer service surcharge is private to the client');
 assert.equal(confirmed.money.total, workerView.money.total + confirmed.money.clientFee - confirmed.money.discount);
 const balance=ok(await t.api('GET','/api/performer/balance',undefined,worker.token));
 assert.ok(balance.cash_debt>0,'cash commission owed to TrackSOS is visible to the worker');
 const ledger=await t.db.query('select sum(amount)::int as balance from ledger_entries where order_id=$1',[id]);
 assert.equal(ledger[0].balance,0,'cash commission double-entry balances');
 assert.equal((await t.db.one<{n:number}>(
   "select count(*)::int as n from ledger_entries where order_id=$1 and kind='cash_commission'",[id]))!.n,2,
   'cash commission recorded once in exactly two balanced ledger entries');

 const financialEntry=await t.db.one<{id:number}>(
   "select id::int as id from ledger_entries where order_id=$1 and performer_id=$2 and account='performer' limit 1",
   [id,worker.id]);
 assert.ok(financialEntry,'worker cash-commission posting must be available to dispute');
 const repeats=await burst('12 concurrent questions about same commission posting',
   Array.from({length:12},(_,i)=>({who:worker,method:'POST',path:'/api/support',
     body:{topic:'Проблема с оплатой',text:'Проверка комиссии, сообщение '+i,
       ledgerEntryId:financialEntry!.id}})));
 assert.ok(repeats.every(x=>x.status===200));
 assert.equal(new Set(repeats.map(x=>x.body.id)).size,1,
   'one payment entry should produce only one support thread');
 const financeThreadId=repeats[0].body.id;
 const messages=await t.db.one<{n:number}>(
   "select count(*)::int as n from support_messages where ticket_id=$1",[financeThreadId]);
 assert.equal(messages?.n,12,'all 12 financial questions survive concurrent retries');

 const payload={
   service:'tow',isSos:true,zoneId:'spb',brand:'Scania',
   address:'Тестовая парковка Санкт-Петербург',destination:'Грузовое СТО на эвакуаторе',
   cargo:'tractor',loaded:'empty',paymentMethod:'cash',continueFrom:id,
 };
 const followups=await burst('12 simultaneous attempts to add tow to one finished repair',
   Array.from({length:12},()=>({who:customer,method:'POST',path:'/api/orders',body:payload})));
 assert.equal(followups.filter(x=>x.status===200).length,1,'only one tow leg may be created');
 assert.ok(followups.every(x=>[200,409].includes(x.status)),'duplicate legs must be rejected predictably');
 const tow=followups.find(x=>x.status===200)!.body.order;
 const joined=ok(await t.api('GET','/api/orders/'+tow.id,undefined,customer.token));
 assert.equal(joined.continuationOf,id);
 assert.equal(joined.caseSummary.stages.length,2);
 assert.equal(joined.caseSummary.confirmedTotal,total);
 assert.equal(ok(await t.api('GET','/api/orders/'+id,undefined,customer.token)).canContinueWithTow,false);
 const stats=ok(await t.api('GET','/api/admin/stats?days=30',undefined,admin.token));
 const count=(await t.db.one<{n:number}>('select count(*)::int as n from orders'))!.n;
 assert.equal(stats.totals.created,count,'all individual service legs counted in service volume');
 assert.equal(stats.incidents.total,count-1,'one two-leg incident counts once as customer case');
 assert.ok(stats.incidents.multistage>=1);
 const history=ok(await t.api('GET','/api/orders?as=client',undefined,customer.token));
 assert.equal(history.find((x:any)=>x.id===id).money.total,total);
 const unbalanced=await t.db.query(
   'select order_id,sum(amount)::bigint as balance from ledger_entries where order_id is not null group by order_id having sum(amount)<>0');
 assert.deepEqual(unbalanced,[],'the ledger remains balanced after concurrent confirmations and tow creation');
});


test('12 simultaneous appeals create one moderator case containing all reports', {timeout:120_000},async()=>{
 const customer=account('client',81);
 const results=await burst('12 concurrent appeals by same customer',
   Array.from({length:12},(_,i)=>({who:customer,method:'POST',path:'/api/appeals',
     body:{text:'Прошу проверить действия исполнителя: повторная жалоба №'+i}})));
 assert.ok(results.every(x=>x.status===200),'each report should be accepted');
 const ids=results.map(x=>x.body.id as string);
 assert.equal(new Set(ids).size,1,'there can be only one open moderation case per subject');
 const rows=await t.db.query<{id:string;text:string}>(
   "select id,text from mod_cases where kind='appeal' and opened_by=$1 and status='open'",[customer.id]);
 assert.equal(rows.length,1,'duplicate appeal cases must never flood the moderator');
 for(let i=0;i<12;i++)
   assert.ok(rows[0].text.includes('№'+i),'moderator must see every repeated submission');
 const queue=ok(await t.api('GET','/api/mod/cases',undefined,moderator.token));
 assert.ok(queue.items.some((item:any)=>item.id===ids[0]));
});
