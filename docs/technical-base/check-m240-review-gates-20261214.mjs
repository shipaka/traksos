import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Client} from 'pg';
const url=new URL(process.env.DATABASE_URL??'http://invalid');
assert.equal(process.env.TRAKSOS_RUN_DISPOSABLE_SCENARIO,'true');
assert.equal(process.env.SANDBOX_INSTANCE,'true');
assert.equal(url.protocol,'postgres:');
assert.equal(url.hostname,'127.0.0.1');
assert.equal(url.pathname,'/traksos_m240_gate_sandbox');
const packet=JSON.parse(await readFile('server/data/dtc-editorial/kamaz-m240-cards.json','utf8'));
const held=new Set(['29:5','91:5','639:19','1188:3','1188:4','1188:5']);
const keys=packet.cards.map(x=>({protocol:x.protocol,make:x.make,ecu:x.ecu,variant:x.variant,code:x.code,canonical_ecu:JSON.stringify([x.ecu,x.variant]),bucket:x.protocol==='OEM'?'lamp':held.has(x.code)?'hold':'pair'}));
assert.equal(keys.length,306);
assert.equal(new Set(keys.map(x=>JSON.stringify([x.protocol,x.make,x.ecu,x.variant,x.code]))).size,306);
const db=new Client({connectionString:url.toString()});
await db.connect();
try{
 await db.query('begin read only');
 await db.query("set local statement_timeout = '10s'");
 const {rows}=await db.query(`
 with input as (select * from jsonb_to_recordset($1::jsonb) as i(protocol text,make text,ecu text,variant text,code text,canonical_ecu text,bucket text)),
 readback as (
  select i.bucket, exists(select 1 from diagnostic_code_candidates as c where
    (c.protocol,c.make,c.ecu,c.variant,c.code)=(i.protocol,i.make,i.ecu,i.variant,i.code)) as staged,
    exists(select 1 from diagnostic_code_candidates as c join diagnostic_code_review_log l on l.candidate_id=c.id
      where (c.protocol,c.make,c.ecu,c.variant,c.code)=(i.protocol,i.make,i.ecu,i.variant,i.code) and l.decision='accepted') as accepted,
    exists(select 1 from diagnostic_codes d where (d.protocol,d.make,d.ecu,d.code)=(i.protocol,i.make,i.canonical_ecu,i.code)) as canonical,
    exists(select 1 from diagnostic_code_publication p where (p.protocol,p.make,p.ecu,p.code)=(i.protocol,i.make,i.canonical_ecu,i.code) and p.audience='driver') as driver_pub,
    exists(select 1 from diagnostic_code_publication p where (p.protocol,p.make,p.ecu,p.code)=(i.protocol,i.make,i.canonical_ecu,i.code) and p.audience='master') as master_pub,
    exists(select 1 from diagnostic_code_applicability p where (p.protocol,p.make,p.ecu,p.code)=(i.protocol,i.make,i.canonical_ecu,i.code)) as applicability
  from input i)
 select bucket, count(*)::int as tracked, count(*) filter(where staged)::int as staged,
  count(*) filter(where accepted)::int as accepted,count(*) filter(where canonical)::int as canonical,
  count(*) filter(where driver_pub)::int as driver_pub,count(*) filter(where master_pub)::int as master_pub,
  count(*) filter(where applicability)::int as applicability
 from readback group by bucket order by bucket
 `,[JSON.stringify(keys)]);
 assert.deepEqual(rows.map(x=>[x.bucket,x.tracked]),[['hold',6],['lamp',32],['pair',268]]);
 console.log(JSON.stringify({profile:'seeded sandbox, read-only transaction',rows},null,2));
}finally{await db.query('rollback');await db.end();}
