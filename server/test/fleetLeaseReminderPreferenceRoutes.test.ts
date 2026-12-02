import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,createHmac} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {createFleetLeasePreferenceCapability} from '../src/services/fleetLeasePreferenceCapability.ts';
import {createFleetLeasePreferenceIntent} from '../src/services/fleetLeasePreferenceIntent.ts';
import {registerFleetLeaseReminderPreferenceRoutes as register,type LeasePreferenceRouteOptions} from '../src/http/fleetLeaseReminderPreferenceRoutes.ts';

const path='/api/fleet/lease-reminder-preferences';
const actorId='10000000-0000-4000-8000-000000000001';
const scope={organizationId:'org-a',authorityEpoch:'epoch-a',recipientId:actorId};
const sessionHash=createHash('sha256').update('test-bearer').digest('hex');
const intent='x'.repeat(48);
const capabilityKey=Buffer.alloc(32,8),header='x-traksos-lease-binding';
function binding(epoch='epoch-a',session=sessionHash){
  const digest=(domain:string,input:unknown)=>createHmac('sha256',capabilityKey)
    .update(domain+'\0').update(JSON.stringify(input)).digest('hex');
  return digest('traksos:lease-ui-session:v1',['test',actorId,session])+'.'+
    digest('traksos:lease-ui-scope:v1',['test',actorId,session,'org-a',epoch,actorId]);
}
const edit={intent,expectedRevision:null,enabled:true,leadDays:[30,7]};
type Row={organization_id:string;recipient_id:string;authority_epoch:string;revision:string;enabled:boolean;lead_days:number[]};
function ctx(body?:unknown,query=''){
  return {req:{headers:{authorization:'Bearer test-bearer',[header]:binding()}},user:{id:actorId,status:'active',owner_id:null,roles:['client']},
    query:new URLSearchParams(query),rawBody:body===undefined?'':JSON.stringify(body),body:body??{}} as unknown as Ctx;
}
function fixture(){
  let stored:Row|null=null,current={...scope},allowed=true,budget=true,issued=false,invalidAfterIssue=false,denyAfterWrite=false;
  const events:string[]=[];let reads=0;
  let afterMutation=()=>{};
  const one=async()=>({allowed:true,today:'2026-12-01'});
  const db={driver:'pg',one,tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    let draft=stored;
    const q={one,query:async(sql:string,p:unknown[]=[])=>{
      if(sql.startsWith('set local'))return [];
      if(sql.startsWith('select organization_id')){++reads;return draft?[{...draft}]:[];}
      events.push('write');
      if(sql.startsWith('update')){
        assert.equal(draft?.revision,p[6]);assert.equal(draft?.authority_epoch,p[7]);
      }else if(draft)return [];
      draft={organization_id:String(p[0]),recipient_id:String(p[1]),authority_epoch:String(p[2]),
        revision:String(p[3]),enabled:Boolean(p[4]),lead_days:[...(p[5] as number[])]};
      afterMutation();return [draft];
    }} as unknown as Queryable;
    const result=await fn(q);stored=draft;
    if(stored&&denyAfterWrite)allowed=false;
    return result;
  }} as unknown as Db;
  const router=new Router();
  const options:LeasePreferenceRouteOptions={enabled:true,allowProduction:()=>allowed,
    authority:{lock:async(_q,who)=>{assert.deepEqual(who,{actorId,sessionHash});return {...current};},
      stillCurrent:async()=>true},
    intents:{issue:async(_who,s,revision)=>{assert.deepEqual(s,current);assert.equal(revision,stored?.revision??null);
      issued=true;if(invalidAfterIssue)current={...current,authorityEpoch:'epoch-b'};return intent;},
      resolve:async(who,t,revision)=>{assert.deepEqual(who,{actorId,sessionHash});return issued&&t===intent&&revision===null?{...scope}:null;},
      verifyBound:(who,s,t,revision)=>who.actorId===actorId&&who.sessionHash===sessionHash&&s.organizationId===scope.organizationId&&s.authorityEpoch===scope.authorityEpoch&&s.recipientId===actorId&&t===intent&&revision===null},
    budget:{consume:async(id,op)=>{assert.equal(id,actorId);events.push(op);return budget;}}};
  options.capability=createFleetLeasePreferenceCapability(db,options.authority!,{
    key:capabilityKey,deploymentId:'test',ttlMs:3000,now:()=>1000,allow:()=>allowed
  });
  return {db,router,options,events,reads:()=>reads,issued:()=>issued,stored:()=>stored,mount:()=>register(router,db,options),
    get:(c=ctx())=>router.match('GET',path)!.route.handler(c),
    post:(c=ctx(edit))=>router.match('POST',path)!.route.handler(c),
    disable:()=>{allowed=false;},limit:()=>{budget=false;},changeEpoch:()=>{current={...current,authorityEpoch:'epoch-b'};},
    onMutation:(fn:()=>void)=>{afterMutation=fn;},
    issueRace:()=>{invalidAfterIssue=true;},postRace:()=>{denyAfterWrite=true;}};
}
test('default off and invalid dependencies mount nothing',()=>{
  const m=fixture();register(m.router,m.db);assert.equal(m.router.match('GET',path),null);
  assert.throws(()=>register(m.router,m.db,{enabled:true}),/dependencies/);
  assert.equal(m.router.match('POST',path),null);
});
test('read defaults off; exact issued intent saves normalized preferences',async()=>{
  const m=fixture();m.mount();
  assert.deepEqual(await m.get(),{value:{revision:null,enabled:false,leadDays:[]},intent});
  const result=await m.post();
  assert.equal(result.status,'saved');assert.deepEqual(result.value.leadDays,[7,30]);
  assert.doesNotMatch(JSON.stringify(result),/org-a|epoch-a|test-bearer/);
  assert.deepEqual(m.events,['lease-preference-read','lease-preference-write','write']);
});
test('forged or absent intent cannot mutate',async()=>{
  const m=fixture();m.mount();await assert.rejects(m.post(),{status:403});
  await m.get();await assert.rejects(m.post(ctx({...edit,intent:'y'.repeat(48)})),{status:403});
  assert.equal(m.stored(),null);
});
test('rejects actor override, duplicate days, query filters and nonowner',async()=>{
  const m=fixture();m.mount();await m.get();
  for(const body of [{...edit,recipientId:actorId},{...edit,leadDays:[7,7]},{...edit,enabled:false}]){
    await assert.rejects(m.post(ctx(body)),{status:400});
  }
  await assert.rejects(m.get(ctx(undefined,'organizationId=other')),{status:400});
  const c=ctx();c.user!.roles=['client','admin'];await assert.rejects(m.get(c),{status:403});
  assert.equal(m.stored(),null);
});
test('deployment gate and budget denial prevent issuing intent',async()=>{
  const off=fixture();off.mount();off.disable();await assert.rejects(off.get(),{status:403});
  const limited=fixture();limited.mount();limited.limit();await assert.rejects(limited.get(),{status:429});
  assert.equal(off.stored(),null);assert.equal(limited.stored(),null);
});
test('epoch changes invalidate issued intent and suppress stale read response',async()=>{
  const m=fixture();m.mount();await m.get();m.changeEpoch();
  await assert.rejects(m.post(),{status:503});assert.equal(m.stored(),null);
  const race=fixture();race.mount();race.issueRace();await assert.rejects(race.get(),{status:409});
});
test('stale revision conflicts; post-commit gate denial does not prove rollback',async()=>{
  const m=fixture();m.mount();await m.get();await m.post();
  assert.equal((await m.post()).status,'conflict');
  assert.equal(m.events.filter(e=>e==='write').length,1);
  const race=fixture();race.mount();await race.get();race.postRace();
  await assert.rejects(race.post(),{status:409});assert.equal(race.stored()?.enabled,true);
});

function realIntentFixture(){
  const m=fixture();let clock=1_000_000;
  const advance=()=>{clock+=3000;};
  const real=createFleetLeasePreferenceIntent(m.db,m.options.authority!,{
    key:Buffer.alloc(32,7),deploymentId:'test',ttlMs:3000,now:()=>clock,allow:m.options.allowProduction!
  });
  m.options.intents=real;
  return {m,real,advance};
}
test('HTTP registrar refuses an intent provider without transactional binding check',()=>{
  const m=fixture();
  const provider=m.options.intents!;
  m.options.intents={issue:provider.issue,resolve:provider.resolve} as typeof provider;
  assert.throws(m.mount,/dependencies/);
  assert.equal(m.router.match('POST',path),null);
});
test('real intent survives fresh canonical write and rejects stale replay',async()=>{
  const {m}=realIntentFixture();m.mount();
  const read=await m.get();
  const body={...edit,intent:read.intent};
  assert.equal((await m.post(ctx(body))).status,'saved');
  await assert.rejects(m.post(ctx(body)),{status:403});
  assert.equal(m.events.filter(e=>e==='write').length,1);
});
test('intent expiring after resolve but before transaction never writes',async()=>{
  const {m,real,advance}=realIntentFixture();
  m.options.intents={...real,resolve:async(...args)=>{
    const result=await real.resolve(...args);advance();return result;
  }};
  m.mount();const read=await m.get();
  await assert.rejects(m.post(ctx({...edit,intent:read.intent})),{status:503});
  assert.equal(m.stored(),null);assert.equal(m.events.filter(e=>e==='write').length,0);
});
test('intent expiring after mutation forces rollback, never success',async()=>{
  const {m,advance}=realIntentFixture();m.onMutation(advance);m.mount();
  const read=await m.get();
  await assert.rejects(m.post(ctx({...edit,intent:read.intent})),{status:503});
  assert.equal(m.events.filter(e=>e==='write').length,1);assert.equal(m.stored(),null);
});
test('deployment gate revocation after mutation forces rollback',async()=>{
  const {m}=realIntentFixture();m.onMutation(m.disable);m.mount();
  const read=await m.get();
  await assert.rejects(m.post(ctx({...edit,intent:read.intent})),{status:503});
  assert.equal(m.events.filter(e=>e==='write').length,1);assert.equal(m.stored(),null);
});

test('missing or malformed cabinet binding rejects before quota and reads',async()=>{
  const m=fixture();m.mount();
  for(const value of [undefined,'a'.repeat(129),binding()+','+binding(),[binding(),binding()]]){
    const c=ctx();c.req.headers[header]=value;
    await assert.rejects(m.get(c),{status:400});
  }
  const p=ctx(edit);delete p.req.headers[header];
  await assert.rejects(m.post(p),{status:400});
  assert.deepEqual(m.events,[]);assert.equal(m.reads(),0);assert.equal(m.issued(),false);
});
test('well-formed wrong session or scope cannot read preferences or issue intent',async()=>{
  const m=fixture();m.mount();
  for(const value of [binding('epoch-b'),binding('epoch-a','b'.repeat(64))]){
    const c=ctx();c.req.headers[header]=value;await assert.rejects(m.get(c),{status:403});
  }
  assert.equal(m.reads(),0);assert.equal(m.issued(),false);
});
test('binding from another scope cannot be combined with a valid edit intent',async()=>{
  const m=fixture();m.mount();await m.get();
  const c=ctx(edit);c.req.headers[header]=binding('epoch-b');
  await assert.rejects(m.post(c),{status:403});
  assert.equal(m.stored(),null);assert.equal(m.events.includes('write'),false);
});
test('binding revocation during mutation rolls back rather than returning success',async()=>{
  const m=fixture();let bound=true;
  const original=m.options.capability!;
  m.options.capability={matches:(...args)=>bound&&original.matches(...args)};
  m.onMutation(()=>{bound=false;});m.mount();await m.get();
  await assert.rejects(m.post(),{status:503});
  assert.equal(m.events.filter(e=>e==='write').length,1);assert.equal(m.stored(),null);
});
test('registrar refuses missing capability and route collisions',()=>{
  const m=fixture();m.options.capability=undefined;
  assert.throws(m.mount,/dependencies/);assert.equal(m.router.match('GET',path),null);
  const n=fixture();n.router.post(path,true,()=>null);
  assert.throws(n.mount,/collision/);assert.equal(n.router.match('GET',path),null);
});
