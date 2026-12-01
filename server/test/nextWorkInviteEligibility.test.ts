import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {NextWorkInviteEligibility} from '../src/services/nextWorkInviteEligibility.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={performerId:id(1),completedOrderId:id(2),sessionHash:'ab'.repeat(32)};
const row={candidate:{user_id:id(1),kind:'master',specialties:['electric'],brands:{MAN:'good'},
  is_priority:false,paused:false,line_status:'online',verification:'approved',lat:59.94,lng:30.3,
  rating:5,accepts_group:true,user_status:'active',schedule:null,extras:null,cash_debt:0},
  order:{id:id(4),clientId:id(5),createdBy:id(5),service:'electric',brand:'MAN',lat:59.95,lng:30.31,
    group_trip:false,verified_only:true,region:'test',vehicleId:id(6),zoneId:id(7)},observed_ms:'1000'};
type Row=typeof row;
function harness(opts:{rows?:(Row|null)[];settings?:{key:string;value:unknown}[];permit?:boolean;fail?:boolean}={}){
  const rows=[...(opts.rows??[row,{...row,observed_ms:'1100'}])];
  const queries:{sql:string;params?:unknown[]}[]=[],calls:unknown[][]=[];
  const q:Queryable={
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{queries.push({sql,params});return (rows.shift()??null) as T|null;},
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{queries.push({sql,params});return (opts.settings??[]) as T[];}
  };
  const svc=new NextWorkInviteEligibility({async permits(tx,s,d,o){
    assert.equal(tx,q);calls.push([s,d,o]);if(opts.fail)throw Error('private');return opts.permit??true;
  }});
  return {svc,q,queries,calls,run:()=>svc.mayShow(q,scope,id(3),id(4))};
}
test('exact existing ordinary invite, canonical rank and mandatory live permission',async()=>{
  const h=harness();assert.equal(await h.run(),true);
  assert.deepEqual(h.calls,[[scope,id(3),id(4)]]);
  assert.equal(h.queries.length,4);
  for(const i of [0,2]){
    const q=h.queries[i]!;
    assert.deepEqual(q.params,[id(1),id(2),id(3),id(4),scope.sessionHash]);
    for(const word of ['performer_blocks','client_prefs','ledger_entries','performer_time_reservations','s.token_hash','o.is_sos is false','d.status=\'ringing\''])
      assert.ok(q.sql.includes(word));
    assert.doesNotMatch(q.sql,/\b(insert|update|delete)\b/i);
  }
});
test('no explicit independent permission or source error denies',async()=>{
  for(const opts of [{permit:false},{fail:true}]){
    const h=harness(opts);assert.equal(await h.run(),false);assert.equal(h.queries.length,2);
  }
});
test('canonical ranking denies refused brand, missing specialty, verification or group mismatch',async()=>{
  for(const candidate of [{...row.candidate,brands:{MAN:'refuse'}},{...row.candidate,specialties:['diag']},
    {...row.candidate,verification:'pending'},{...row.candidate,accepts_group:false}]){
    const r={...row,candidate,order:{...row.order,group_trip:true}};
    const h=harness({rows:[r]});assert.equal(await h.run(),false);assert.equal(h.calls.length,0);
  }
});
test('live settings radius/debt override applies without cache',async()=>{
  for(const settings of [{key:'dispatch',value:{radiusKm:0.01}},{key:'fees',value:{cashDebtLimit:0}}]){
    const h=harness({settings:[settings],rows:[{...row,candidate:{...row.candidate,cash_debt:1}}]});
    assert.equal(await h.run(),false);assert.equal(h.calls.length,0);
  }
});
test('unsupported service, absent coordinates and malformed settings deny',async()=>{
  for(const service of ['consult','tow','ecu','unknown']){
    const h=harness({rows:[{...row,order:{...row.order,service}}]});assert.equal(await h.run(),false);
  }
  const h=harness({rows:[{...row,candidate:{...row.candidate,lat:0,lng:0}}]});assert.equal(await h.run(),false);
  const bad=harness({settings:[{key:'dispatch',value:{radiusKm:'220'}}]});assert.equal(await bad.run(),false);
});
test('disappearance, changed evidence or rollback after independent permission deny',async()=>{
  for(const after of [null,{...row,observed_ms:'999'},
    {...row,observed_ms:'1100',order:{...row.order,vehicleId:id(8)}},
    {...row,observed_ms:'1100',candidate:{...row.candidate,brands:{MAN:'excellent'}}}]){
    const h=harness({rows:[row,after]});assert.equal(await h.run(),false);assert.equal(h.calls.length,1);
  }
});
test('invalid identifiers cannot query',async()=>{
  const h=harness();assert.equal(await h.svc.mayShow(h.q,scope,id(3),scope.completedOrderId),false);
  assert.equal(h.queries.length,0);
});
