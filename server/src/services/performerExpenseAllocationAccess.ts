import type {Db,Queryable} from '../db/index.ts';
import {forbidden,type AuthedCtx} from '../http/router.ts';
import {sha256} from '../util.ts';

export type AllocationOperation='capability'|'history'|'reconciliation'|'reimbursement'|'write'|'recovery';
export type AllocationPilotPolicy=(q:Queryable,scope:Readonly<{actorId:string;operation:AllocationOperation}>)=>Promise<boolean>;
export type AllocationPilot={schemaReady:true;authorize:AllocationPilotPolicy};

export function allocationPilotEnabled(db:Db,baseEnabled:boolean,production:boolean,pilot?:AllocationPilot){
  return !production&&baseEnabled===true&&db.driver==='pg'&&pilot?.schemaReady===true&&typeof pilot.authorize==='function';
}
function bearerHash(c:AuthedCtx){
  const value=c.headers?.authorization;
  // Same canonical token digest as AuthService, no URL or alternate token.
  // Reject ambiguous framing, without accepting a role from the body.
  if(typeof value!=='string'||!/^Bearer [^\s,]{1,512}$/.test(value))throw forbidden();
  const raw=c.req?.rawHeaders??[];
  let headers=0;
  for(let i=0;i<raw.length;i+=2)if(raw[i]?.toLowerCase()==='authorization')headers++;
  if(headers!==1)throw forbidden();
  return sha256(value.slice(7));
}
export async function withAllocationPilot<T>(db:Db,pilot:AllocationPilot,c:AuthedCtx,operation:AllocationOperation,
  run:(bound:Db)=>Promise<T>):Promise<T>{
  if(db.driver!=='pg'||pilot?.schemaReady!==true||typeof pilot.authorize!=='function')throw forbidden();
  if(!c.user||c.user.status!=='active'||!c.user.roles.some(r=>r==='master'||r==='tow'))throw forbidden();
  const digest=bearerHash(c),actorId=c.user.id;
  return db.tx(async q=>{
    // Existing expense writers acquire actor before source and order locks.
    // Always use that order, including for revocation/role changes.
    const actor=await q.one<{roles:string[]}>(`select roles from users where id=$1 and status='active'
      and deleted_at is null and delete_requested_at is null and admin_preview_until is null
      and ('master'=any(roles) or 'tow'=any(roles)) ${(operation==='write'||operation==='recovery')?'for update':'for share'}`,[actorId]);
    if(!actor||!actor.roles.some(r=>(r==='master'||r==='tow')&&c.user.roles.includes(r)))throw forbidden();
    const session=async()=>q.one(`select 1 as ok from sessions where token_hash=$1 and user_id=$2
      and expires_at>clock_timestamp() for share`,[digest,actorId]);
    if(!await session())throw forbidden();
    const tables=await q.one<{ready:boolean}>(`select to_regclass('performer_expenses') is not null
      and to_regclass('performer_expense_allocation_versions') is not null ready`);
    if(tables?.ready!==true||await pilot.authorize(q,{actorId,operation})!==true)throw forbidden('Распределение расходов недоступно');
    // Keep service reads and writes in this transaction. Nested service tx
    // uses this same connection, never starts a second transaction.
    const bound:Db={driver:'pg',query:q.query.bind(q),one:q.one.bind(q),tx:fn=>fn(q),
      async exec(){throw Error('Pilot transaction does not permit DDL');},
      async close(){throw Error('Pilot transaction does not own connection');}};
    const result=await run(bound);
    if(!await session())throw forbidden();
    return result;
  });
}
