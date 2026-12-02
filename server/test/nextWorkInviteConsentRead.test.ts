import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {NextWorkInviteConsentRead} from '../src/services/nextWorkInviteConsent.ts';
const actor={performerId:'00000000-0000-4000-8000-000000000001',sessionHash:'ab'.repeat(32)};
type Row={enabled:boolean;revision:string|number;terms_version:string};
function harness(opts:{row?:Row|null;enabled?:boolean;permit?:boolean;auth?:(boolean|'pending')[];fail?:boolean;decisions?:boolean[];final?:Row|null}={}){
  const auth=[...(opts.auth??[true,true])],calls:string[]=[];let reads=0;const decisions=[...(opts.decisions??[true,true])];
  const q:Queryable={
    async query<T>(sql:string):Promise<T[]>{calls.push(sql);return [];},
    async one<T>(sql:string):Promise<T|null>{calls.push(sql);
      if(sql.includes('from sessions')){const a=auth.shift();return (a?{deletion_pending:a==='pending'}:null) as T|null;}
      if(opts.fail)throw Error('db failure');reads++;return (reads>1&&opts.final!==undefined?opts.final:opts.row??null) as T|null;}
  };
  const db:Db={...q,driver:'pg',async tx<T>(fn:(q:Queryable)=>Promise<T>){return fn(q);},
    async exec(){throw Error('unexpected');},async close(){}};
  return {svc:new NextWorkInviteConsentRead(db,{async permitsRead(tx,a){assert.equal(tx,q);assert.deepEqual(a,actor);return opts.permit??(decisions.shift()===true);}},
    {enabled:opts.enabled??true,termsVersion:'v2'}),calls};
}
test('missing row returns explicit disabled revision zero only after live authority',async()=>{
  const h=harness();assert.deepEqual(await h.svc.read(actor),{kind:'current',enabled:false,effective:false,revision:0,
    termsVersion:'v2',acceptedTermsVersion:null,canEnable:true});
  assert.match(h.calls[0]!,/pg_advisory_xact_lock/);
  assert.equal(h.calls.filter(x=>x.includes('from sessions')).length,2);
});
test('prior terms and disabled rollout distinguish stored preference from effective grant',async()=>{
  for(const opts of [{row:{enabled:true,revision:'2',terms_version:'v1'}},
    {row:{enabled:true,revision:'2',terms_version:'v2'},enabled:false}]){
    const h=harness(opts);const r=await h.svc.read(actor);
    assert.equal(r.kind,'current');if(r.kind==='current'){assert.equal(r.enabled,true);assert.equal(r.effective,false);}
  }
});
test('safe sixteen-digit revision supported but malformed overflow denied',async()=>{
  const h=harness({row:{enabled:true,revision:'9007199254740991',terms_version:'v2'}});
  const r=await h.svc.read(actor);assert.equal(r.kind,'current');if(r.kind==='current'){assert.equal(r.revision,Number.MAX_SAFE_INTEGER);}
  const bad=harness({row:{enabled:true,revision:'9007199254740992',terms_version:'v2'}});
  assert.deepEqual(await bad.svc.read(actor),{kind:'unknown'});
});
test('authority denial, revocation or unavailable storage never masquerades as disabled',async()=>{
  for(const opts of [{permit:false},{auth:[true,false]},{fail:true}]){
    const h=harness(opts);assert.deepEqual(await h.svc.read(actor),{kind:'unknown'});
  }
});

test('pending deletion preserves stored consent but hides effective grant and enable capability',async()=>{
  const h=harness({row:{enabled:true,revision:'3',terms_version:'v2'},auth:[true,'pending']});
  assert.deepEqual(await h.svc.read(actor),{kind:'current',enabled:true,effective:false,revision:3,
    termsVersion:'v2',acceptedTermsVersion:'v2',canEnable:false});
});
test('late independent denial and changed stored revision or terms produce unknown',async()=>{
  const row={enabled:true,revision:'3',terms_version:'v2'};
  for(const opts of [{row,decisions:[true,false]},{row,final:{...row,revision:'4'}},{row,final:null},
    {row,final:{...row,terms_version:'v1'}},{row:null,final:row}]){
    assert.deepEqual(await harness(opts).svc.read(actor),{kind:'unknown'});
  }
});
