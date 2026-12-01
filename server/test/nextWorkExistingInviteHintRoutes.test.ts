import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Router,type AuthUser,type Ctx} from '../src/http/router.ts';
import {NEXT_WORK_HINT_PATH,readNextWorkInviteHint,registerNextWorkExistingInviteHintRoutes,type InviteHintHttpDeps} from '../src/http/nextWorkExistingInviteHintRoutes.ts';
import type {InviteHint} from '../src/services/nextWorkExistingInviteHint.ts';

const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'synthetic',name:null,roles:['master'],status:'active',owner_id:null};
const token=Buffer.alloc(32,7).toString('base64url');
const sessionHash=createHash('sha256').update(token).digest('hex');
function context():Ctx{
  const headers={authorization:'Bearer '+token};
  return {req:{headers} as Ctx['req'],params:{},query:new URLSearchParams(),body:{completedOrderId:id(2)},
    user:actor,ip:'127.0.0.1',rawBody:JSON.stringify({completedOrderId:id(2)}),headers};
}
function harness(opts:{auth?:Array<AuthUser|null>;budget?:boolean;result?:InviteHint;times?:number[];fail?:boolean}={}){
  const events:string[]=[],scopes:unknown[]=[];
  const auth=[...(opts.auth??[actor,actor])],times=[...(opts.times??[1000,1200])];
  const d:InviteHintHttpDeps={
    auth:{async authenticate(t){assert.equal(t,token);events.push('auth');return auth.shift()??null;}},
    budget:{async reserve(x){events.push('budget');scopes.push(x);return opts.budget??true;}},
    reader:{async read(x){events.push('read');scopes.push(x);if(opts.fail)throw new Error('private');
      return opts.result??{kind:'existing_invite',expiresAtMs:2000};}},
    now:()=>times.shift()??NaN
  };return {d,events,scopes};
}
test('route absent by default, in sandbox and outside production',()=>{
  const {d}=harness();
  for(const config of [{sandbox:false,production:true},{enabled:true,sandbox:true,production:true},
    {enabled:true,sandbox:false,production:false}]){
    const r=new Router();registerNextWorkExistingInviteHintRoutes(r,d,config);
    assert.equal(r.match('POST',NEXT_WORK_HINT_PATH),null);
  }
  const r=new Router();registerNextWorkExistingInviteHintRoutes(r,d,{enabled:true,sandbox:false,production:true});
  assert.deepEqual(r.match('POST',NEXT_WORK_HINT_PATH)?.route.auth,['master']);
  assert.equal(r.match('GET',NEXT_WORK_HINT_PATH),null);
});
test('exact canonical authentication and budget surround read; closed response',async()=>{
  const result={kind:'existing_invite' as const,expiresAtMs:2000,secret:'never forward'};
  const h=harness({result});assert.deepEqual(await readNextWorkInviteHint(context(),h.d),
    {kind:'existing_invite',expiresAtMs:2000});
  assert.deepEqual(h.events,['auth','budget','read','auth']);
  assert.deepEqual(h.scopes,[{performerId:actor.id,sessionHash},{performerId:actor.id,completedOrderId:id(2),sessionHash}]);
});
test('invalid input, query bearer, foreign actor fields and wrong roles never reach dependencies',async()=>{
  const c=context();
  const bad:Ctx[]=[{...c,user:null},{...c,user:{...actor,roles:['client']}},
    {...c,query:new URLSearchParams('token='+token)},
    {...c,body:{completedOrderId:id(2),performerId:id(3)}},
    {...c,body:{completedOrderId:id(2),sessionHash}},
    {...c,body:{completedOrderId:'not-uuid'}},{...c,rawBody:'x'.repeat(1025)},
    {...c,req:{headers:{}} as Ctx['req']},
    {...c,req:{headers:{authorization:'Bearer '+token+'='}} as Ctx['req']}];
  for(const ctx of bad){const h=harness();assert.deepEqual(await readNextWorkInviteHint(ctx,h.d),{kind:'hidden'});assert.deepEqual(h.events,[]);}
});
test('initial canonical identity mismatch and budget refusal prevent read',async()=>{
  for(const opts of [{auth:[null]},{auth:[{...actor,id:id(3)}]},{budget:false}]){
    const h=harness(opts);assert.deepEqual(await readNextWorkInviteHint(context(),h.d),{kind:'hidden'});
    assert.equal(h.events.includes('read'),false);
  }
});
test('revocation, role change and identity change after read hide result',async()=>{
  for(const second of [null,{...actor,status:'blocked'},{...actor,roles:['client']},{...actor,id:id(3)}]){
    const h=harness({auth:[actor,second]});
    assert.deepEqual(await readNextWorkInviteHint(context(),h.d),{kind:'hidden'});
    assert.deepEqual(h.events,['auth','budget','read','auth']);
  }
});
test('expired deadline, invalid deadline and clock rollback fail closed',async()=>{
  for(const opts of [{times:[1000,2000]},{times:[1000,999]},{times:[1000,NaN]},
    {result:{kind:'existing_invite' as const,expiresAtMs:NaN}}]){
    const h=harness(opts);assert.deepEqual(await readNextWorkInviteHint(context(),h.d),{kind:'hidden'});
  }
});
test('reader errors and hidden evidence disclose no private details',async()=>{
  for(const opts of [{fail:true},{result:{kind:'hidden' as const}}]){
    const h=harness(opts);assert.deepEqual(await readNextWorkInviteHint(context(),h.d),{kind:'hidden'});
  }
});
