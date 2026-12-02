import type {Db,Queryable} from '../db/index.ts';
import {config} from '../config.ts';

type Mode='run'|'receipt';
export type IncidentAuthorityOperatorPolicy={enabled:boolean;database:string;operatorLogin:string;operatorOid:string;deploymentId:string;ownerId:string};
type Scope={sessionHash:string;mode:Mode;epoch:string};
export type IssueAuthority=Scope&{expectedEpoch:string|null;ttlSeconds:number};
export type RevokeAuthority=Scope;
type Result={status:'issued'|'revoked'|'already_revoked';epoch:string}|{status:'denied'|'uncertain'};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const name=/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/;
const oid=/^[1-9][0-9]{0,9}$/;
const validPolicy=(p:IncidentAuthorityOperatorPolicy|undefined):p is IncidentAuthorityOperatorPolicy=>
  p?.enabled===true&&name.test(p.database)&&name.test(p.operatorLogin)&&oid.test(p.operatorOid)&&
  Number(p.operatorOid)<=4294967295&&uuid.test(p.deploymentId)&&uuid.test(p.ownerId);
const valid=(s:Scope)=>!!s&&typeof s.sessionHash==='string'&&hex.test(s.sessionHash)&&
  (s.mode==='run'||s.mode==='receipt')&&typeof s.epoch==='string'&&uuid.test(s.epoch);
const denied=():Result=>({status:'denied'});
type Principal={database:string;login:string;effective:string;oid:string;primary:boolean;isolation:string};
type Ack={status:string;epoch:string};
async function pin(q:Queryable,p:IncidentAuthorityOperatorPolicy){
  const r=await q.one<Principal>(`select current_database() as database,session_user::text as login,
    current_user::text as effective,(select oid::text from pg_catalog.pg_roles where rolname=session_user) as oid,
    not pg_is_in_recovery() as primary,current_setting('transaction_isolation') as isolation`);
  return !!r&&r.database===p.database&&r.login===p.operatorLogin&&r.effective===p.operatorLogin&&
    r.oid===p.operatorOid&&r.primary===true&&r.isolation==='read committed';
}
/** Offline operator only. Dedicated operator connection, no HTTP path and
 * no fallback to direct table mutations. Unknown commit is never replayed. */
export function createIncidentAuthorityOperator(db:Db,p:IncidentAuthorityOperatorPolicy|undefined){
  if(config.sandboxInstance||db.driver!=='pg'||!validPolicy(p))return null;
  const policy={...p};
  async function apply(input:IssueAuthority|RevokeAuthority,action:'issue'|'revoke'):Promise<Result>{
    if(!valid(input))return denied();
    const s:Scope={sessionHash:input.sessionHash,mode:input.mode,epoch:input.epoch};
    const issue=action==='issue'?input as IssueAuthority:null;
    if(issue&&(!(issue.expectedEpoch===null||(typeof issue.expectedEpoch==='string'&&uuid.test(issue.expectedEpoch)))||
      issue.expectedEpoch===s.epoch||!Number.isSafeInteger(issue.ttlSeconds)||issue.ttlSeconds<60||issue.ttlSeconds>86400))return denied();
    const expected=issue?.expectedEpoch??null,ttl=issue?.ttlSeconds??0;
    let entered=false;
    try{return await db.tx<Result>(async q=>{
      await q.query("select set_config('statement_timeout','5000ms',true),set_config('lock_timeout','5000ms',true)");
      if(!await pin(q,policy))return denied();
      entered=true;
      const args=[policy.deploymentId,policy.ownerId,s.sessionHash,s.mode,s.epoch];
      const rows=action==='issue'?await q.query<Ack>(`select status,epoch from
        incident_batch_control.issue_authority($1::uuid,$2::uuid,$3::text,$4::text,$5::uuid,$6::uuid,$7::integer)`,[...args,expected,ttl]):
        await q.query<Ack>(`select status,epoch from
        incident_batch_control.revoke_authority($1::uuid,$2::uuid,$3::text,$4::text,$5::uuid)`,args);
      if(rows.length===0)return denied();
      const r=rows[0];
      if(rows.length!==1||!r||r.epoch!==s.epoch||
        (action==='issue'?r.status!=='issued':r.status!=='revoked'&&r.status!=='already_revoked'))
        throw Error('incident_authority_operator_ack');
      if(!await pin(q,policy))throw Error('incident_authority_operator_scope_changed');
      return {status:r.status as 'issued'|'revoked'|'already_revoked',epoch:s.epoch};
    });}catch{return entered?{status:'uncertain'}:denied();}
  }
  return {issue:(i:IssueAuthority)=>apply(i,'issue'),revoke:(i:RevokeAuthority)=>apply(i,'revoke')};
}
