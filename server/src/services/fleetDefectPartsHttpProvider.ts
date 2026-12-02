import {createHash,timingSafeEqual} from 'node:crypto';
import {z} from 'zod';
import type {Queryable} from '../db/index.ts';
import {forbidden,conflict} from '../http/router.ts';
import type {DefectPartsHttpProvider,DefectPartsIssueInput} from '../http/fleetDefectPartsRoutes.ts';
import type {DefectOrganizationAuthorizer,DefectOrganizationRequest,DefectOrganizationGrant} from './fleetOrganizationDefectRead.ts';
import {FleetDefectPartsRead,type DefectPartsReadPolicy} from './fleetDefectPartsRead.ts';
import {FleetDefectPartsEvidence,type DefectPartsEvidencePolicy} from './fleetDefectPartsEvidence.ts';
import {FleetDefectPartsDemandBridge} from './fleetDefectPartsDemandBridge.ts';
import {FleetDefectPartsReceiptRead} from './fleetDefectPartsReceiptRead.ts';
import type {FleetDefectPartsReviewIntent} from './fleetDefectPartsReviewIntent.ts';

type Scope=Parameters<DefectPartsReadPolicy['authorize']>[1];
type Actor=Parameters<DefectPartsHttpProvider['read']>[0];
type Target=Parameters<DefectPartsHttpProvider['read']>[2];
type Operation=Parameters<DefectPartsHttpProvider['canDisclose']>[4];
type ReadInput=Parameters<DefectPartsHttpProvider['read']>[3];
type WriteInput=Parameters<DefectPartsHttpProvider['append']>[3];
type ReceiptInput=Parameters<NonNullable<DefectPartsHttpProvider['receipts']>>[3];
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const stamp=z.object({version:z.string().regex(/^[A-Za-z0-9_-]{1,160}$/),canRequestReview:z.boolean()}).strict();
type Stamp=z.output<typeof stamp>;

// Must be implemented using current canonical #345 ACL, actual session
// and authoritative monotonic versions. A technical read grant alone
// cannot authorize any of these operations. No defaults or role inference.
export interface DefectPartsProviderAuthority{
  check(q:Queryable,s:Scope,bearer:string,operation:Operation):Promise<Stamp|null>;
  // Request-local evidence policy; it must independently verify immutable
  // intent, exact actor/selection, applicability and reviewer authority.
  evidence(s:Scope,bearer:string):DefectPartsEvidencePolicy;
  // Existing shared plan, verified cross-sheet mappings only. Null means
  // unavailable; do not generate demandRef, reserve or create procurement.
  canonicalDemand(q:Queryable,s:Scope):Promise<unknown>;
}
function context(req:DefectOrganizationRequest,g:DefectOrganizationGrant,t:Target):Scope{
  if(g.canReadDefectSheets!==true||req.actor.status!=='active'||g.actorId!==req.actor.id||
    g.organizationId!==req.organizationId||g.vehicleId!==req.vehicleId||
    ![g.actorId,g.organizationId,g.vehicleId,g.legacyOwnerId,g.membershipId,g.vehicleScopeId,t.sheetId].every(v=>uuid.safeParse(v).success)||
    !Number.isInteger(t.revision)||t.revision<1||t.revision>10000)throw forbidden();
  return Object.freeze({actorId:g.actorId,ownerId:g.legacyOwnerId,organizationId:g.organizationId,
    vehicleId:g.vehicleId,membershipId:g.membershipId,vehicleScopeId:g.vehicleScopeId,
    sheetId:t.sheetId,revision:t.revision,canPlan:true});
}
function bound(q:Queryable,req:DefectOrganizationRequest,g:DefectOrganizationGrant):DefectOrganizationAuthorizer{
  // B and H use the already-open outer transaction; never acquire a second
  // transaction or silently reuse the grant for a different request.
  return {async withAccess<T>(r:DefectOrganizationRequest,fn:(q:Queryable,g:DefectOrganizationGrant)=>Promise<T>){
    if(r.actor.id!==req.actor.id||r.actor.status!=='active'||r.organizationId!==req.organizationId||r.vehicleId!==req.vehicleId)
      throw forbidden();
    return fn(q,{...g});
  }};
}
function fingerprint(s:Scope,bearer:string,op:Operation,a:Stamp){
  return createHash('sha256').update(JSON.stringify([s,op,a,createHash('sha256').update(bearer).digest('hex')])).digest('hex');
}
function issueFingerprint(s:Scope,bearer:string,a:Stamp,input:DefectPartsIssueInput,intentId:string){
  return createHash('sha256').update(JSON.stringify(['issue-v1',fingerprint(s,bearer,'append',a),input,intentId])).digest('hex');
}
function equal(a:unknown,b:unknown){return JSON.stringify(a)===JSON.stringify(b);}

export class FleetDefectPartsHttpProvider implements DefectPartsHttpProvider{
  constructor(private readonly authorizer:DefectOrganizationAuthorizer,private readonly authority:DefectPartsProviderAuthority,
    private readonly issuer?:FleetDefectPartsReviewIntent){}
  private async check(q:Queryable,s:Scope,bearer:string,op:Operation){
    const value=stamp.safeParse(await this.authority.check(q,s,bearer,op));
    if(!value.success||op==='append'&&!value.data.canRequestReview)throw forbidden();
    return value.data;
  }
  private async within<T>(actor:Actor,bearer:string,t:Target,op:Operation,fn:(q:Queryable,s:Scope,adapter:DefectOrganizationAuthorizer,initial:Stamp)=>Promise<T>){
    const req={actor,organizationId:t.organizationId,vehicleId:t.vehicleId};
    if(!bearer||actor.status!=='active')throw forbidden();
    return this.authorizer.withAccess(req,async(q,g)=>{
      const s=context(req,g,t),initial=await this.check(q,s,bearer,op);
      const result=await fn(q,s,bound(q,req,g),initial);
      if(!equal(context(req,g,t),s))throw forbidden();
      return result;
    });
  }
  async read(actor:Actor,bearer:string,t:Target,input:ReadInput){
    if(input.expectedRevision!==t.revision)throw conflict('revision_conflict');
    return this.within(actor,bearer,t,'read',async(q,s,adapter,initial)=>{
      const req={actor,organizationId:s.organizationId,vehicleId:s.vehicleId};
      const evidence=new FleetDefectPartsEvidence(this.authority.evidence(s,bearer));
      const authorize=async()=>equal(await this.check(q,s,bearer,'read'),initial);
      const reader=new FleetDefectPartsRead(adapter,{
        authorize, reviews:(tx,ctx,items)=>evidence.reviews(tx,ctx,items),
      });
      const readProjection=()=>reader.read(req,s.sheetId,s.revision,input.selections);
      const projection=await readProjection();
      const bridge=new FleetDefectPartsDemandBridge({
        authorize,
        async readProjection(){const next=await readProjection();
          if(!equal(projection,next))throw conflict('parts_snapshot_changed');return next;},
        readCanonical:(tx,ctx)=>this.authority.canonicalDemand(tx,ctx),
      });
      const demand=await bridge.read(q,s),last=await this.check(q,s,bearer,'read');
      if(!equal(initial,last))throw conflict('parts_snapshot_changed');
      return {actorId:s.actorId,organizationId:s.organizationId,vehicleId:s.vehicleId,
        canRequestReview:last.canRequestReview,fence:fingerprint(s,bearer,'read',last),projection,demand};
    });
  }
  async issue(actor:Actor,bearer:string,t:Target,input:DefectPartsIssueInput){
    if(!this.issuer)throw forbidden();
    if(input.expectedRevision!==t.revision)throw conflict('revision_conflict');
    const issuer=this.issuer;
    return this.within(actor,bearer,t,'append',async(q,s,_adapter,initial)=>{
      const {expectedRevision:_expected,...request}=input;
      const result=await issuer.issue(q,s,createHash('sha256').update(bearer,'utf8').digest('hex'),request);
      if(result.requestId!==input.requestId||!uuid.safeParse(result.intentId).success)throw forbidden();
      // Re-resolve the exact newly issued intent under the same locks.
      await issuer.evidence(s,bearer).resolve(q,s,{requestId:input.requestId,previousId:input.previousId,
        selection:input.selection,intentId:result.intentId});
      const last=await this.check(q,s,bearer,'append');
      if(!equal(initial,last))throw conflict('intent_authority_changed');
      return {actorId:s.actorId,organizationId:s.organizationId,vehicleId:s.vehicleId,sheetId:s.sheetId,
        revision:s.revision,...result,fence:issueFingerprint(s,bearer,last,input,result.intentId)};
    });
  }
  async canDiscloseIssue(actor:Actor,bearer:string,t:Target,input:DefectPartsIssueInput,intentId:string,fence:string){
    if(!this.issuer||input.expectedRevision!==t.revision||!uuid.safeParse(intentId).success||!/^[a-f0-9]{64}$/.test(fence))return false;
    const issuer=this.issuer;
    return this.within(actor,bearer,t,'append',async(q,s,_adapter,initial)=>{
      if(!timingSafeEqual(Buffer.from(issueFingerprint(s,bearer,initial,input,intentId),'hex'),Buffer.from(fence,'hex')))return false;
      await issuer.evidence(s,bearer).resolve(q,s,{requestId:input.requestId,previousId:input.previousId,
        selection:input.selection,intentId});
      const last=await this.check(q,s,bearer,'append');
      return equal(initial,last);
    });
  }
  async append(actor:Actor,bearer:string,t:Target,input:WriteInput){
    if(input.expectedRevision!==t.revision)throw conflict('revision_conflict');
    return this.within(actor,bearer,t,'append',async(q,s)=>{
      const evidence=new FleetDefectPartsEvidence(this.authority.evidence(s,bearer));
      const {expectedRevision:_expected,...command}=input;
      const result=await evidence.append(q,s,command);
      // Version may legitimately change due to the append itself. Recheck
      // authority inside the transaction and fence the resulting version.
      const last=await this.check(q,s,bearer,'append');
      return {actorId:s.actorId,organizationId:s.organizationId,vehicleId:s.vehicleId,sheetId:s.sheetId,
        revision:s.revision,requestId:input.requestId,...result,fence:fingerprint(s,bearer,'append',last)};
    });
  }
  async receipts(actor:Actor,bearer:string,t:Target,input:ReceiptInput){
    if(input.expectedRevision!==t.revision)throw conflict('revision_conflict');
    return this.within(actor,bearer,t,'receipt',async(q,s,adapter,initial)=>{
      const reader=new FleetDefectPartsReceiptRead(adapter,{
        authorize:async()=>equal(await this.check(q,s,bearer,'receipt'),initial),
      });
      const {expectedRevision:_expected,...filter}=input;
      const page=await reader.read({actor,organizationId:s.organizationId,vehicleId:s.vehicleId},s.sheetId,s.revision,filter);
      const last=await this.check(q,s,bearer,'receipt');
      if(!equal(initial,last))throw conflict('receipt_snapshot_changed');
      return {actorId:s.actorId,organizationId:s.organizationId,vehicleId:s.vehicleId,
        ...page,fence:fingerprint(s,bearer,'receipt',last)};
    });
  }
  async canDisclose(actor:Actor,bearer:string,t:Target,fence:string,op:Operation){
    if(!/^[a-f0-9]{64}$/.test(fence)||!['read','append','receipt'].includes(op))return false;
    return this.within(actor,bearer,t,op,async(_q,s,_adapter,a)=>
      timingSafeEqual(Buffer.from(fingerprint(s,bearer,op,a),'hex'),Buffer.from(fence,'hex')));
  }
}
