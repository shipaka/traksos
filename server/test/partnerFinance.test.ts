import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {PartnerFinance} from '../src/services/partnerFinance.ts';

const admin={id:'admin',roles:['admin']} as any;
const partner={id:'partner',roles:['insurer']} as any;
const client={id:'client',roles:['client']} as any;

function mock(request:{id:string;kind:string;assigned_to:string|null;status:string}={id:'req',kind:'insurance',assigned_to:'partner',status:'completed'},existing=false){
  const queries:{sql:string;params:any[]}[]=[];
  const db:any={
    tx:async(fn:any)=>fn(db),
    one:async(sql:string,params:any[])=>{
      queries.push({sql,params});
      if(sql.startsWith('select id,kind,assigned_to,status'))return request;
      if(sql.startsWith('select id from partner_finance_entries'))return existing?{id:'entry'}:null;
      if(sql.startsWith('insert into partner_finance_entries'))return {id:'entry',partner_id:params[0],amount_kopecks:params[3]};
      return null;
    },
    query:async(sql:string,params:any[])=>{
      queries.push({sql,params});
      return [];
    },
  };
  return {db,queries};
}

test('only admin can register a positive justified accrual',async()=>{
  const {db,queries}=mock();
  await assert.rejects(new PartnerFinance(db).recordAccrual(client,'req',100,'Act 123'));
  await assert.rejects(new PartnerFinance(db).recordAccrual(admin,'req',0,'Act 123'));
  await assert.rejects(new PartnerFinance(db).recordAccrual(admin,'req',100,''));
  const entry=await new PartnerFinance(db).recordAccrual(admin,'req',100,'Act 123');
  assert.equal(entry.partner_id,'partner');
  assert.ok(queries.some(q=>q.params.includes('partner_finance.accrual')));
});
test('no accrual for unfinished, unassigned or already accrued request',async()=>{
  await assert.rejects(new PartnerFinance(mock({id:'req',kind:'insurance',assigned_to:'partner',status:'submitted'}).db).recordAccrual(admin,'req',100,'Act 123'));
  await assert.rejects(new PartnerFinance(mock({id:'req',kind:'inspection',assigned_to:null,status:'completed'}).db).recordAccrual(admin,'req',100,'Act 123'));
  await assert.rejects(new PartnerFinance(mock(undefined,true).db).recordAccrual(admin,'req',100,'Act 123'));
});
test('partner can see only own ledger',async()=>{
  const {db,queries}=mock();
  await assert.rejects(new PartnerFinance(db).mine(client));
  await new PartnerFinance(db).mine(partner);
  assert.equal(queries.length,2);
  assert.ok(queries.every(q=>q.params[0]==='partner'));
  assert.match(queries[0].sql,/r\.number::text as request_number/);
  assert.match(queries[0].sql,/r\.assigned_to=e\.partner_id/);
  assert.match(queries[0].sql,/r\.kind=e\.kind/);
  assert.match(queries[0].sql,/r\.id is not null\) as case_accessible/);
});

test('confirmed payout cannot exceed the request balance',async()=>{
  const calls:{sql:string;params:any[]}[]=[];
  const db:any={
    tx:async(fn:any)=>fn(db),
    one:async(sql:string,params:any[])=>{
      calls.push({sql,params});
      if(sql.startsWith('select id,kind,assigned_to from'))return {id:'req',kind:'inspection',assigned_to:'partner'};
      if(sql.includes('as balance'))return {balance:'2500'};
      if(sql.startsWith('select id from partner_finance_entries'))return null;
      if(sql.startsWith('insert into partner_finance_entries'))return {id:'payout',amount_kopecks:params[3]};
      return null;
    },
    query:async(sql:string,params:any[])=>{calls.push({sql,params});return [];},
  };
  const finance=new PartnerFinance(db);
  await assert.rejects(finance.recordPayout(client,'req',500,'transfer-001'));
  await assert.rejects(finance.recordPayout(admin,'req',2600,'transfer-001'));
  await assert.rejects(finance.recordPayout(admin,'req',100,''));
  const result=await finance.recordPayout(admin,'req',2500,'transfer-001');
  assert.equal(result.amount_kopecks,2500);
  assert.ok(calls.some(c=>c.params.includes('partner_finance.payout')));
  assert.ok(calls.some(c=>c.sql.includes('for update')));
});

test('reversal cannot reduce a paid or absent balance',async()=>{
  const calls:{sql:string;params:any[]}[]=[];
  const db:any={
    tx:async(fn:any)=>fn(db),
    one:async(sql:string,params:any[])=>{
      calls.push({sql,params});
      if(sql.startsWith('select id,kind,assigned_to from'))return {id:'req',kind:'insurance',assigned_to:'partner'};
      if(sql.includes('as balance'))return {balance:'300'};
      if(sql.startsWith('insert into partner_finance_entries'))return {id:'reversal',amount_kopecks:params[3]};
      return null;
    },
    query:async(sql:string,params:any[])=>{calls.push({sql,params});return [];},
  };
  const finance=new PartnerFinance(db);
  await assert.rejects(finance.recordReversal(client,'req',100,'Correction'));
  await assert.rejects(finance.recordReversal(admin,'req',400,'Correction'));
  await assert.rejects(finance.recordReversal(admin,'req',100,''));
  const entry=await finance.recordReversal(admin,'req',300,'Correction');
  assert.equal(entry.amount_kopecks,300);
  assert.ok(calls.some(c=>c.params.includes('partner_finance.reversal')));
});

test('inspection-only finance access never includes insurance entries',async()=>{
  const {db,queries}=mock();
  const operator={id:'operator',roles:['inspection_operator']} as any;
  await new PartnerFinance(db).mine(operator);
  assert.equal(queries.length,2);
  assert.ok(queries.every(q=>q.sql.includes("kind='inspection'")));
  assert.ok(queries.every(q=>q.params[0]==='operator'&&q.params[1]===false));
});


test('PG: ledger case number matches queue and detail; reassignment removes link but not own entry',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const adminUser=await t.login('+79990000001');const owner=await t.login('+79997809561');const agent=await t.login('+79997809562','insurer');const other=await t.login('+79997809563','insurer');
  const v=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX',year:2019,plate:'А561АА178'},owner.token));
  const row=await t.db.one<{id:string;number:string}>(`insert into vehicle_service_requests(owner_id,requested_by,vehicle_id,kind,assigned_to,status) values($1,$1,$2,'inspection',$3,'completed') returning id,number::text as number`,[owner.id,v.id,agent.id]);assert.ok(row);
  await t.db.query(`insert into partner_finance_entries(partner_id,request_id,kind,amount_kopecks,entry_type,note,created_by) values($1,$2,'inspection',10000,'accrual','Fixture only',$3)`,[agent.id,row.id,adminUser.id]);
  const read=async(path:string,token=agent.token)=>ok(await t.api('GET',path,undefined,token));
  const queue=await read('/api/insurer/inspections/page?view=history');
  const detail=await read('/api/insurer/inspections/'+row.id);
  assert.equal(queue.items.find((x:any)=>x.id===row.id).number,row.number);assert.equal(detail.number,row.number);
  let finance=await read('/api/insurer/finance');const entry=finance.entries.find((x:any)=>x.request_id===row.id);assert.equal(entry.request_number,row.number);assert.equal(entry.case_accessible,true);
  await t.db.query('update vehicle_service_requests set assigned_to=$2 where id=$1',[row.id,other.id]);
  finance=await read('/api/insurer/finance');const historical=finance.entries.find((x:any)=>x.request_id===row.id);assert.equal(historical.case_accessible,false);assert.equal(historical.request_number,null);assert.equal(historical.amount_kopecks,'10000');
  assert.equal((await t.api('GET','/api/insurer/inspections/'+row.id,undefined,agent.token)).status,404);
  assert.ok(!(await read('/api/insurer/finance',other.token)).entries.some((x:any)=>x.request_id===row.id));
 }finally{await t.close();}
});
