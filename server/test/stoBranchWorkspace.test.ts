import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Db, Queryable } from '../src/db/index.ts';
import { Router } from '../src/http/router.ts';
import { StoBranchWorkspace, type StoBranchGrant } from '../src/services/stoBranchWorkspace.ts';
import { registerStoBranchWorkspaceRoutes } from '../src/http/stoBranchWorkspaceRoutes.ts';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
const actor = id(1), org = id(2), center = id(3), owner = id(4), other = id(5);
const at = new Date('2026-12-01T05:00:00Z');
const since = new Date('2026-11-01T00:00:00Z');
const grant: StoBranchGrant = { actorId:actor, organizationId:org, centerId:center, centerOwnerId:owner, legalPeriodFrom:since, validUntil:null };
function fixture(grants: StoBranchGrant[] = [grant], opts: { inactive?:boolean; changedOwner?:boolean; badRows?:boolean; revokeDuringRead?:boolean } = {}) {
  const calls: { sql:string; args:unknown[] }[] = [];
  const query = async (sql:string, args:unknown[] = []): Promise<any[]> => {
    calls.push({sql,args});
    if (sql.startsWith('set transaction')) return [];
    if (sql.includes('transaction_timestamp')) return [{at}];
    if (sql.includes('from users')) return [{status:opts.inactive?'blocked':'active'}];
    if (sql.includes('from service_centers')) return opts.changedOwner?[]:[{id:args[0],name:'Филиал',address:'Адрес',inn:'private'}];
    if (sql.includes('from service_bookings')) return opts.badRows?[{status:'closed',n:'1'}]:[{status:'waiting_part',n:'2',amount:999}];
    throw new Error('unexpected query');
  };
  const q = { query, one:async (sql:string,args?:unknown[]) => (await query(sql,args))[0]??null } as Queryable;
  const db = {driver:'pg',tx:async (fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as Db;
  let grantReads=0;
  const workspace = new StoBranchWorkspace(db,{grants:async (tx,a,o,t)=>{
    assert.equal(tx,q); assert.equal(a,actor); assert.equal(o,org); assert.equal(t,at); return opts.revokeDuringRead && ++grantReads > 1 ? [] : grants;
  }});
  return {workspace,calls};
}
test('list exposes only verified branches and never queries booking details', async()=>{
  const {workspace,calls}=fixture();
  const result=await workspace.read(actor,org);
  assert.deepEqual(result.branches,[{centerId:center,name:'Филиал',address:'Адрес'}]);
  assert.equal(result.selected,null);
  assert.ok(!calls.some(c=>c.sql.includes('service_bookings')));
});
test('selected branch counts are scoped to center, owner and legal period', async()=>{
  const {workspace,calls}=fixture();
  const result=await workspace.read(actor,org,center);
  assert.equal(result.selected?.counts.waiting_part,2);
  assert.equal(result.selected?.counts.new,0);
  assert.equal(result.selected?.coverage,'current_legal_period_operational_only');
  assert.ok(!JSON.stringify(result).includes('amount'));
  const read=calls.find(c=>c.sql.includes('from service_bookings'))!;
  assert.deepEqual(read.args.slice(0,4),[center,owner,since,at]);
  assert.match(read.sql,/b\.center_id=\$1 and c\.owner_id=\$2/);
});
test('foreign branch, empty membership and inactive account deny before booking access',async()=>{
  for(const [f,chosen] of [[fixture(),other],[fixture([]),center],[fixture([grant],{inactive:true}),center]] as const){
    await assert.rejects(f.workspace.read(actor,org,chosen),{status:403});
    assert.ok(!f.calls.some(c=>c.sql.includes('service_bookings')));
  }
});
test('expired, cross-company, duplicate and changed owner evidence fail closed',async()=>{
  for(const f of [fixture([{...grant,validUntil:at}]),fixture([{...grant,organizationId:other}]),
    fixture([grant,grant]),fixture([grant],{changedOwner:true}),fixture([grant],{badRows:true})]){
    await assert.rejects(f.workspace.read(actor,org,center),{status:503});
  }
});
test('route is absent by default; enabled route rejects duplicate or unexpected selectors',()=>{
  const {workspace}=fixture(); const router=new Router();
  registerStoBranchWorkspaceRoutes(router,workspace);
  assert.equal(router.match('GET','/api/service/branch-workspace'),null);
  registerStoBranchWorkspaceRoutes(router,workspace,true);
  const route=router.match('GET','/api/service/branch-workspace')!.route;
  assert.equal(route.auth,true);
  assert.throws(()=>route.handler({user:{id:actor},query:new URLSearchParams('organizationId='+org+'&organizationId='+other)}),{status:400});
  assert.throws(()=>route.handler({user:{id:actor},query:new URLSearchParams('organizationId='+org+'&actorId='+other)}),{status:400});
});

test('fresh authorization fence rejects revocation after initial snapshot',async()=>{
  const {workspace,calls}=fixture([grant],{revokeDuringRead:true});
  await assert.rejects(workspace.read(actor,org,center),{status:403});
  assert.equal(calls.filter(c=>c.sql.startsWith('set transaction')).length,2);
  assert.ok(calls.filter(c=>c.sql.includes('from users')).every(c=>c.sql.includes('delete_requested_at is null') && c.sql.includes('admin_preview_until is null')));
});
