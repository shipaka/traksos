import type { Queryable } from '../db/index.ts';
import { TECHBASE_CATALOG, techBaseAudience, type TechDocument } from '../domain/techbase.ts';
import { projectTechRevisions, type TechRevisionRecord } from '../domain/techRevisionAudit.ts';
import type { TechRevisionActor, TechRevisionAuthority, TechRevisionCommand } from './techRevisionStore.ts';
import { techLinkDigest, type TechLinkReadAuthority } from './techRevisionReadGate.ts';

const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
type UserRow={id:string;phone:string;roles:string[]};
type Principal={userId:string;roles:readonly string[]};
type CommandInput=Parameters<TechRevisionAuthority['authorize']>[1];
type Action='submit'|'technical_review'|'rights_review'|'publish'|'withdraw';
export interface TechCanonicalPolicy {
  // Must delegate to existing staff/insurer allowlist policy, not a second list.
  accountAllowed(phone:string,roles:readonly string[]):boolean;
  // Must bind document-specific grant, actual actor and current role/session.
  canAct(q:Queryable,principal:Principal,document:TechDocument,action:Action):Promise<boolean>;
  // Must verify actual source and evidence; publishing revalidates both reviews.
  verifyCommand(q:Queryable,input:{principal:Principal;document:TechDocument;
    command:TechRevisionCommand;record:TechRevisionRecord|null;mode:'append'|'replay'}):Promise<boolean>;
  // Verify current source and rights, not just the presence of stored references.
  verifyCurrent(q:Queryable,input:{principal:Principal;document:TechDocument;
    record:TechRevisionRecord;digest:string}):Promise<boolean>;
}
function actionOf(c:TechRevisionCommand):Action {
  return c.kind==='review'?(c.reviewType==='technical'?'technical_review':'rights_review'):c.kind;
}

/** Candidate: no default policy or new user roles. Caller holds document lock. */
export class TechRevisionLiveAuthority implements TechRevisionAuthority,TechLinkReadAuthority {
  constructor(private policy:TechCanonicalPolicy) {
    if(!policy||typeof policy.accountAllowed!=='function'||typeof policy.canAct!=='function'||
      typeof policy.verifyCommand!=='function'||typeof policy.verifyCurrent!=='function')
      throw new Error('TechBase canonical policy required');
  }
  private async principal(q:Queryable,actor:TechRevisionActor):Promise<Principal|null> {
    if(!uuid.test(actor?.userId??'')||!/^[a-f0-9]{64}$/.test(actor?.sessionId??''))return null;
    // Lock user first, then session, matching existing password-change order.
    const u=await q.one<UserRow>(`select id,phone,roles from users where id=$1 and status='active'
      and deleted_at is null and delete_requested_at is null and admin_preview_until is null for share`,[actor.userId]);
    if(!u||u.id!==actor.userId||typeof u.phone!=='string'||!Array.isArray(u.roles)||
      u.roles.some(r=>typeof r!=='string')||this.policy.accountAllowed(u.phone,u.roles)!==true)return null;
    const session=await q.one<{ok:number}>(`select 1 as ok from sessions where token_hash=$1 and user_id=$2
      and expires_at>clock_timestamp() for share`,[actor.sessionId,actor.userId]);
    if(session?.ok!==1)return null;
    return {userId:u.id,roles:[...u.roles]};
  }
  async roles(q:Queryable,actor:TechRevisionActor):Promise<readonly string[]|null> {
    const p=await this.principal(q,actor);
    return p&&techBaseAudience(p.roles).length?p.roles:null;
  }
  async authorize(q:Queryable,input:CommandInput):Promise<boolean> {
    const {actor,command,mode,history}=input;
    const p=await this.principal(q,actor);
    const document=TECHBASE_CATALOG.find(d=>d.id===command.documentId);
    if(!p||!document||!techBaseAudience(p.roles).includes(document.audience))return false;
    const action=actionOf(command);
    if(await this.policy.canAct(q,p,document,action)!==true)return false;
    if(mode==='preflight')return !!await this.principal(q,actor);
    const projection=projectTechRevisions(document.id,history);
    if(!projection.ok)return false;
    const record=projection.history.find(r=>r.submission.revisionId===command.revisionId)??null;
    const submission=command.kind==='submit'?command:record?.submission;
    // Withdraw must remain possible when metadata changed or rights expired.
    if(command.kind!=='withdraw'){
      if(!submission||submission.rightsMode!=='link_only'||
        submission.metadataDigest!==techLinkDigest(document)||submission.sourceReviewedOn!==document.reviewedOn)return false;
      if(command.kind==='publish'&&(record?.technicalReview?.decision!=='approve'||
        record?.rightsReview?.decision!=='approve'))return false;
    }
    if(await this.policy.verifyCommand(q,{principal:p,document,command,record,mode})!==true)return false;
    // Clock-based expiry may change even while rows are locked.
    const final=await this.principal(q,actor);
    return !!final&&techBaseAudience(final.roles).includes(document.audience)&&
      await this.policy.canAct(q,final,document,action)===true;
  }
  async authorizeCurrent(q:Queryable,input:Parameters<TechLinkReadAuthority['authorizeCurrent']>[1]):Promise<boolean>{
    const {actor,record,digest}=input;
    const p=await this.principal(q,actor);
    const document=TECHBASE_CATALOG.find(d=>d.id===input.document.id);
    if(!p||!document||!techBaseAudience(p.roles).includes(document.audience)||
      techLinkDigest(input.document)!==techLinkDigest(document)||digest!==techLinkDigest(document)||
      record.state!=='published'||record.submission.documentId!==document.id||
      record.submission.rightsMode!=='link_only'||record.submission.metadataDigest!==digest||
      record.submission.sourceReviewedOn!==document.reviewedOn||
      record.technicalReview?.decision!=='approve'||record.rightsReview?.decision!=='approve')return false;
    if(await this.policy.verifyCurrent(q,{principal:p,document,record,digest})!==true)return false;
    const final=await this.principal(q,actor);
    return !!final&&techBaseAudience(final.roles).includes(document.audience);
  }
}
