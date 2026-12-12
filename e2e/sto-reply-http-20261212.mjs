import assert from 'node:assert/strict';
import pg from 'pg';
import {issueSandboxTicket,SANDBOX_USER_PHONE} from '../server/src/services/sandboxTickets.ts';

const base=process.env.SANDBOX_BROWSER_BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.TRAKSOS_RUN_DISPOSABLE_SCENARIO,'true');
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const db=new pg.Client({connectionString:process.env.DATABASE_URL});
await db.connect();
const request=(path,auth,body)=>fetch(base+path,{method:body===undefined?'GET':'POST',
 headers:{...(auth?{authorization:'Bearer '+auth}:{}),...(body!==undefined?{'content-type':'application/json'}:{})},
 body:body===undefined?undefined:JSON.stringify(body)});
async function token(role,audiences){
 const session=await request('/api/sandbox/exchange',null,{ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)});
 assert.equal(session.status,200);const {token}=await session.json();
 for(const a of audiences){
  const offer=await request('/api/offers/current/'+a,token).then(r=>r.json());
  if(offer?.id)assert.ok((await request('/api/offers/'+offer.id+'/accept',token,{})).ok);
 }
 return token;
}
try{
 const client=await token('client',['privacy','client']),station=await token('service',['privacy','performer']);
 const setup=(await db.query('select c.id center,u.id client from service_centers c join users s on s.id=c.owner_id cross join users u where s.phone=$1 and u.phone=$2 limit 1',
  [SANDBOX_USER_PHONE.service,SANDBOX_USER_PHONE.client])).rows[0];assert.ok(setup);
 for(const [input,wanted,expected,legacy] of [['25:99','12:00',null,null],[undefined,'24:00',null,null],
    ['00:00','12:00','00:00',null],['23:59','12:00','23:59',null],[undefined,'12:00',null,'25:99']]){
  const id=(await db.query(`insert into service_bookings(center_id,client_id,created_by,need,when_day,when_time,status,accept_time)
   values($1,$2,$2,'electric',current_date+1,$3,$4,$5) returning id`,[setup.center,setup.client,wanted,legacy?'expected':'new',legacy])).rows[0].id;
  if(!legacy){
   const reply=await request('/api/base/bookings/'+id+'/respond',station,{action:'accept',time:input});
   assert.equal(reply.status,expected?200:400,await reply.text());
   const row=(await db.query('select status,accept_time from service_bookings where id=$1',[id])).rows[0];
   assert.deepEqual(row,{status:expected?'expected':'new',accept_time:expected});
  }
  const clientRead=await request('/api/bookings/'+id,client);
  assert.equal(clientRead.status,200);const view=await clientRead.json();
  assert.equal(view.acceptTime,expected);assert.equal(view.acceptTimeInvalid,Boolean(legacy));
  assert.equal(view.whenTimeInvalid,wanted==='24:00');
  console.log('PASS HTTP and PostgreSQL',input??'inherited',wanted,expected,legacy??'');
 }
}finally{await db.end()}
