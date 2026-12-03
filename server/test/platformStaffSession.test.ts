import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {bindStaffSession,requireStaffSession,reserveStaffInviteAttempt,staffInviteAttemptAction,staffInviteAttemptLimit} from '../src/services/platformStaffSession.ts';
import {sha256} from '../src/util.ts';

const actor:AuthUser={id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',phone:'+79996664801',name:null,roles:['client'],status:'active',owner_id:null};
const token='A'.repeat(43);
const bound=bindStaffSession(actor,'Bearer '+token);
type Call={sql:string;params:unknown[]};
function mock(row:unknown){
  const calls:Call[]=[];
  const q:Queryable={
    async one<T>(sql:string,params:unknown[]=[]){calls.push({sql,params});return row as T|null;},
    async query<T>(sql:string,params:unknown[]=[]){calls.push({sql,params});return [] as T[];},
  };
  return {q,calls};
}
test('staff session binding accepts only actual bearer format and stores only digest',()=>{
  assert.equal(bound.sessionHash,sha256(token));
  assert.equal(bound.id,actor.id);
  assert.ok(!JSON.stringify(bound).includes(token));
  for(const header of [undefined,token,'bearer '+token,'Bearer '+token+' ','Bearer '+sha256(token),'Bearer '+token+', '+token])
    assert.throws(()=>bindStaffSession(actor,header),{status:401});
});
test('staff session fence binds exact actor hash and live expiry under a transaction lock',async()=>{
  const {q,calls}=mock({ok:1});
  await requireStaffSession(q,bound);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].params,[bound.sessionHash,actor.id]);
  assert.match(calls[0].sql,/expires_at>clock_timestamp\(\).*for share/s);
});
test('staff session fence fails closed for missing expired or malformed session',async()=>{
  for(const row of [null,{ok:0},{ok:'1'}]){
    const {q}=mock(row);
    await assert.rejects(()=>requireStaffSession(q,bound),{status:401});
  }
  const {q,calls}=mock({ok:1});
  await assert.rejects(()=>requireStaffSession(q,{...bound,sessionHash:'invalid'}),{status:401});
  assert.equal(calls.length,0);
});
test('owner invite admission records only actor and action before lookup',async()=>{
  const {q,calls}=mock({n:String(staffInviteAttemptLimit-1)});
  await reserveStaffInviteAttempt(q,actor.id);
  assert.equal(calls.length,2);
  assert.match(calls[0].sql,/created_at>clock_timestamp\(\)-interval '1 hour'/);
  assert.deepEqual(calls[0].params,[actor.id,staffInviteAttemptAction]);
  assert.deepEqual(calls[1].params,[actor.id,staffInviteAttemptAction,{}]);
  assert.match(calls[1].sql,/values\(\$1,\$2,null,\$3,clock_timestamp\(\)\)/);
});
test('invite admission rejects exhausted quota and does not write another attempt',async()=>{
  for(const n of [String(staffInviteAttemptLimit),'999999999999999999999999999']){
    const {q,calls}=mock({n});
    await assert.rejects(()=>reserveStaffInviteAttempt(q,actor.id),{status:429});
    assert.equal(calls.length,1);
  }
});
test('invite admission fails closed when count is unavailable or malformed',async()=>{
  for(const row of [null,{n:'-1'},{n:'1.5'},{n:1}]){
    const {q,calls}=mock(row);
    await assert.rejects(()=>reserveStaffInviteAttempt(q,actor.id),/staff quota unavailable/);
    assert.equal(calls.length,1);
  }
});
