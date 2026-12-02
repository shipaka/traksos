import type {Db,Queryable} from '../db/index.ts';
import type {AuditWindow} from '../services/adminAuditSnapshot.ts';
import {adminAuditEvidenceCommitment} from '../services/adminAuditEvidence.ts';
import {readAdminAuditMappedProjection} from '../services/adminAuditMappedProjection.ts';
import {createAdminAuditEvidenceIssuer,type AuditEvidenceIssuerOptions,type AuditIssueResult} from './adminAuditEvidenceIssuer.ts';
import {auditTime} from './adminAuditSourceProof.ts';

export interface AuditEvidenceIssuanceOptions extends AuditEvidenceIssuerOptions{
  collectorRole:string;expectedDatabase:string;window:AuditWindow;
}
const role=(v:unknown):v is string=>typeof v==='string'&&/^[a-z][a-z0-9_]{0,62}$/.test(v);
const unavailable=():AuditIssueResult=>({status:'unavailable'});
interface Connection {login:string;effective:string;db:string;primary:boolean;read_only:string;isolation:string;backend_pid:number;now_ms:string}
async function inspect(q:Queryable,login:string,database:string){
  const c=await q.one<Connection>(
    `select session_user::text as login,current_user::text as effective,current_database()::text as db,
      not pg_is_in_recovery() as primary,current_setting('transaction_read_only') as read_only,
      current_setting('transaction_isolation') as isolation,pg_backend_pid() as backend_pid,
      floor(extract(epoch from clock_timestamp())*1000)::bigint::text as now_ms`);
  if(!c||c.login!==login||c.effective!==login||c.db!==database||c.primary!==true||
    c.read_only!=='on'||c.isolation!=='repeatable read'||!Number.isSafeInteger(c.backend_pid)||c.backend_pid<=0||
    typeof c.now_ms!=='string'||!/^(0|[1-9][0-9]{0,15})$/.test(c.now_ms))return null;
  const nowMs=Number(c.now_ms);return auditTime(nowMs)?{pid:c.backend_pid,nowMs}:null;
}
/** Trusted offline orchestration. The supplied Db must be a dedicated,
 * least-privileged collector connection, not the web/runtime pool.
 * No DB write, publication, enablement, or authority to retry a write.
 */
export function createAdminAuditEvidenceIssuance(db:Db,o:AuditEvidenceIssuanceOptions|null){
  try{
    if(!o||db.driver!=='pg'||!role(o.collectorRole)||!role(o.expectedDatabase)||
      o.expectedDatabase.includes('sandbox')||!adminAuditEvidenceCommitment(o.window,[]))return null;
    const issuer=createAdminAuditEvidenceIssuer(o);if(!issuer)return null;
    const login=o.collectorRole,database=o.expectedDatabase,w=structuredClone(o.window);
    return async(proofs:unknown):Promise<AuditIssueResult>=>{
      try{
        // Capture submitted independent proof artifacts before any await.
        if(!Array.isArray(proofs)||proofs.length!==3)return unavailable();
        const input=structuredClone(proofs);
        return await db.tx(async q=>{
          await q.query('set transaction isolation level repeatable read read only');
          await q.query('set local search_path = pg_catalog, public, pg_temp');
          await q.query("set local statement_timeout = '3000ms'");
          await q.query("set local lock_timeout = '1000ms'");
          const first=await inspect(q,login,database);
          if(!first||first.nowMs<w.toMs)return unavailable();
          const projection=await readAdminAuditMappedProjection(q,w);
          if(projection.status!=='available')return unavailable();
          const last=await inspect(q,login,database);
          if(!last||last.pid!==first.pid||last.nowMs<first.nowMs)return unavailable();
          return issuer({window:w,rows:projection.rows,proofs:input,nowMs:last.nowMs});
        });
      }catch{return unavailable();}
    };
  }catch{return null;}
}
