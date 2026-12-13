import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import pg from 'pg';
import {issueSandboxTicket,SANDBOX_USER_PHONE} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL??process.env.PUBLIC_URL,ds=process.env.DATABASE_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.match(ds,/^postgres:\/\/postgres@127\.0\.0\.1:\d+\/(traksos_dispatcher_sandbox|traksos_workdesk_sandbox)$/);
assert.equal(process.env.TRAKSOS_RUN_DISPOSABLE_SCENARIO,'true');
const health=await fetch(base+'/api/health').then(x=>x.json());assert.ok(health.sandbox&&health.db);
const token=async role=>{
 const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
 assert.equal(r.status,200);return (await r.json()).token;
};
const admin=await token('admin');const hdr={authorization:'Bearer '+admin};const owner=await token('owner');
for(const kind of ['privacy','client']){
 const r=await fetch(base+'/api/offers/current/'+kind,{headers:hdr});const d=await r.json();
 if(d?.id)assert.equal((await fetch(base+'/api/offers/'+d.id+'/accept',{method:'POST',headers:{...hdr,'content-type':'application/json'},body:'{}'})).status,200);
}
const db=new pg.Client({connectionString:ds});await db.connect();
let expected;
try{
 expected=(await db.query(`insert into orders(number,client_id,created_by,service,status,address,description,created_at,en_route_at)
 select 890300+g,id,id,'electric','en_route','Только учебная заявка','Проверяем время выезда',now()-interval '2 hours',
        case when g=1 then now()-interval '21 minutes 10 seconds' end
 from users cross join generate_series(1,3) g where phone=$1 returning id,number,en_route_at`,[SANDBOX_USER_PHONE.owner])).rows;
 assert.equal(expected.length,3);
 await db.query(`insert into order_events(order_id,type,created_at)
 select id,'depart',case number when 890301 then now()-interval '55 minutes' else now()-interval '37 minutes 10 seconds' end
 from orders where number in (890301,890302)`);
 await db.query(`insert into order_events(order_id,type,created_at)
 select id,'note',now()-g*interval '3 seconds' from orders cross join generate_series(1,6) g
 where number between 890301 and 890303`);
}finally{await db.end();}
const fetchSet=async path=>{
 const r=await fetch(base+path,{headers:hdr});assert.equal(r.status,200);
 return (await r.json()).filter(o=>o.number>=890301&&o.number<=890303).sort((a,b)=>a.number-b.number);
};
const all=await fetchSet('/api/admin/live');
assert.equal(all.length,3);
assert.equal(all[0].en_route_at,expected.find(o=>o.number===890301).en_route_at.toISOString());
assert.ok(all[0].depart_event_at<all[0].en_route_at);
assert.equal(all[1].en_route_at,null);assert.ok(all[1].depart_event_at);
assert.equal(all[2].en_route_at,null);assert.equal(all[2].depart_event_at,null);
assert.ok(all.every(x=>x.events.length===5&&x.events.every(e=>e.type==='note')));
const search=await fetchSet('/api/admin/live/search?view=all&q=Только+учебная+заявка');
assert.deepEqual(search.map(o=>[o.en_route_at,o.depart_event_at]),all.map(o=>[o.en_route_at,o.depart_event_at]));
assert.deepEqual(await fetchSet('/api/admin/live/search?view=alerts'),[]);
assert.equal((await fetch(base+'/api/admin/live/search?view=all',{headers:{authorization:'Bearer '+owner}})).status,403);
console.log('PASS real PostgreSQL: authoritative departure, historic fallback outside 5 events, no estimate, unchanged alerts and ACL');
const b=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM,args:['--disable-dev-shm-usage']}:{}); 
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const writes=[],errors=[];
 try{
 await c.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','admin');localStorage.setItem('traksos.cookie','1');},admin);
 await c.route('**/*',r=>{const q=r.request(),u=new URL(q.url());if(u.origin!==base)return r.abort();
  if(q.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.continue();
  if(q.method()!=='GET'){writes.push(q.method()+' '+u.pathname);return r.abort();}
  return r.continue();});
 const p=await c.newPage();p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(7500);
 await p.goto(base+'/#/admin/section/dispatch');
 const row=n=>p.getByRole('row').filter({has:p.getByText('№'+n,{exact:true})});
 await row(890301).getByText(/Текущий этап: 21 мин/).waitFor();
 await row(890302).getByText(/Текущий этап: 37 мин/).waitFor();
 await row(890303).getByText('Время этапа не подтверждено',{exact:true}).waitFor();
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 console.log('PASS departure stage in real Chromium',width,height);
 }finally{await c.close();}
}}finally{await b.close();}
