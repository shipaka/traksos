import { z } from 'zod';
import { bad, conflict, forbidden, HttpError, parse, type Router, type AuthedCtx, type AuthUser } from './router.ts';
import type { AuthService } from '../services/auth.ts';

const uuid=z.string().uuid().transform(v=>v.toLowerCase());
const id=z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
const token=z.string().regex(/^[A-Za-z0-9_-]{1,160}$/);
const revision=z.number().int().min(1).max(10000);
const selection=z.object({lineId:id,defectId:id,catalogPartId:id,
  article:z.string().trim().min(1).max(160),quantity:z.number().int().min(1).max(10000)}).strict();
const readInput=z.object({expectedRevision:revision,selections:z.array(selection).max(200)}).strict();
const writeInput=z.object({expectedRevision:revision,requestId:uuid,previousId:uuid.nullable(),
  intentId:uuid,selection}).strict();
const issueInput=z.object({expectedRevision:revision,requestId:uuid,previousId:uuid.nullable(),
  selection,action:z.enum(['review','withdraw'])}).strict();
const issueResult=z.object({actorId:uuid,organizationId:uuid,vehicleId:uuid,sheetId:uuid,
  revision,requestId:uuid,intentId:uuid,fence:token}).strict();
const line=selection.extend({component:z.string().min(1).max(160),state:z.enum([
  'needs_compatibility','incompatible','needs_mechanic_confirmation','confirmed_for_planning'])}).strict();
const count=z.number().int().min(0).max(100000).nullable();
const group=z.object({skuId:uuid,demandRef:uuid,required:z.number().int().min(1).max(100000),
  sourceLineIds:z.array(id).min(1).max(100),status:z.enum(['unknown','covered','planned','shortfall']),
  remaining:count,suggestedStock:count,additionalShortfall:count}).strict();
const projection=z.object({sheetId:uuid,revision,lines:z.array(line).max(200)}).strict();
const demand=z.object({sheetId:uuid,revision,state:z.enum(['unavailable','partial','linked']),
  groups:z.array(group).max(100),unlinkedLineIds:z.array(id).max(200),
  reservationCreated:z.literal(false),purchaseCreated:z.literal(false)}).strict();
const readResult=z.object({actorId:uuid,organizationId:uuid,vehicleId:uuid,
  fence:token,canRequestReview:z.boolean(),projection,demand}).strict();
const receipt=z.object({actorId:uuid,organizationId:uuid,vehicleId:uuid,sheetId:uuid,
  revision,requestId:uuid,eventId:uuid,replayed:z.boolean(),fence:token}).strict();
type Scope=Readonly<{organizationId:string;vehicleId:string;sheetId:string;revision:number}>;
type ReadInput=z.output<typeof readInput>;
type WriteInput=z.output<typeof writeInput>;
export type DefectPartsIssueInput=z.output<typeof issueInput>;
type Operation='read'|'append'|'receipt';
const receiptInput=z.union([z.object({expectedRevision:revision,requestId:uuid}).strict(),
  z.object({expectedRevision:revision,beforeEventId:uuid.nullable()}).strict()]);
const historicalItem=z.object({sheetId:uuid,revision,eventId:uuid,requestId:uuid,
  recordedAt:z.string().datetime()}).strict();
const receiptPage=z.object({actorId:uuid,organizationId:uuid,vehicleId:uuid,sheetId:uuid,revision,
  fence:token,items:z.array(historicalItem).max(20),nextBeforeEventId:uuid.nullable(),
  observation:z.enum(['observed','not_observed'])}).strict();

// No production provider by default. It must acquire canonical organization
// locks, verify the live session inside the transaction, and use A/B/C/D
// rather than trusting selections as evidence. Read returns one atomic
// projection + demand snapshot, never two independently cached results.
// The disclosure fence must be independently revalidated after commit.
export interface DefectPartsHttpProvider {
  read(actor:AuthUser,bearer:string,scope:Scope,input:ReadInput):Promise<unknown>;
  append(actor:AuthUser,bearer:string,scope:Scope,input:WriteInput):Promise<unknown>;
  issue?(actor:AuthUser,bearer:string,scope:Scope,input:DefectPartsIssueInput):Promise<unknown>;
  canDiscloseIssue?(actor:AuthUser,bearer:string,scope:Scope,input:DefectPartsIssueInput,intentId:string,fence:string):Promise<boolean>;
  // Optional independent historical receipt provider; no append/replay.
  receipts?(actor:AuthUser,bearer:string,scope:Scope,input:z.output<typeof receiptInput>):Promise<unknown>;
  canDisclose(actor:AuthUser,bearer:string,scope:Scope,fence:string,operation:Operation):Promise<boolean>;
}
const unauth=()=>new HttpError(401,'unauthorized','Войдите снова');
function bearer(c:AuthedCtx){
  const h=c.headers.authorization;
  if(typeof h!=='string'||!/^Bearer [A-Za-z0-9_-]{20,256}$/.test(h)||
    c.query.has('token')||c.query.has('access_token'))throw unauth();
  return h.slice(7);
}
function sameActor(a:AuthUser,b:AuthUser){
  return a.id===b.id&&a.status==='active'&&b.status==='active'&&a.owner_id===b.owner_id&&
    [...a.roles].sort().join(',')===[...b.roles].sort().join(',');
}
async function authenticate(auth:Pick<AuthService,'authenticate'>,c:AuthedCtx,t:string){
  const actor=await auth.authenticate(t);
  if(!actor||!c.user||!sameActor(actor,c.user))throw unauth();
  return actor;
}
function scope(c:AuthedCtx,rev:number):Scope{
  return Object.freeze({organizationId:parse(uuid,c.params.orgId),vehicleId:parse(uuid,c.params.vehicleId),
    sheetId:parse(uuid,c.params.sheetId),revision:rev});
}
function bodyLimit(c:AuthedCtx){
  if(typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody,'utf8')>128*1024)
    throw new HttpError(413,'too_large');
  if([...c.query.keys()].length)throw bad('unexpected_query');
}
function response<T extends z.ZodTypeAny>(schema:T,raw:unknown):z.output<T>{
  const parsed=schema.safeParse(raw);
  if(!parsed.success)throw new Error('invalid_defect_parts_provider_response');
  return parsed.data;
}
function validateRead(r:z.output<typeof readResult>,a:AuthUser,s:Scope,input:ReadInput){
  const p=r.projection,d=r.demand;
  if(r.actorId!==a.id||r.organizationId!==s.organizationId||r.vehicleId!==s.vehicleId||
     p.sheetId!==s.sheetId||d.sheetId!==s.sheetId||p.revision!==s.revision||d.revision!==s.revision)throw forbidden();
  const chosen=new Map(input.selections.map(l=>[l.lineId,l]));
  const lines=new Map(p.lines.map(l=>[l.lineId,l]));
  if(chosen.size!==input.selections.length||lines.size!==p.lines.length||chosen.size!==lines.size)
    throw conflict('parts_snapshot_changed');
  for(const l of p.lines){
    const c=chosen.get(l.lineId);
    if(!c||c.defectId!==l.defectId||c.catalogPartId!==l.catalogPartId||
      c.article!==l.article||c.quantity!==l.quantity)throw conflict('parts_snapshot_changed');
  }
  const seen=new Set<string>(),skus=new Set<string>(),refs=new Set<string>();
  for(const g of d.groups){
    if(skus.has(g.skuId)||refs.has(g.demandRef))throw conflict('invalid_demand_snapshot');
    skus.add(g.skuId);refs.add(g.demandRef);let sum=0;
    for(const key of g.sourceLineIds){
      const l=lines.get(key);
      if(!l||seen.has(key)||l.state!=='confirmed_for_planning'||l.quantity>1000)
        throw conflict('invalid_demand_snapshot');
      seen.add(key);sum+=l.quantity;
    }
    if(sum!==g.required|| (g.status==='unknown'?
      g.remaining!==null||g.suggestedStock!==null||g.additionalShortfall!==null:
      g.remaining===null||g.suggestedStock===null||g.additionalShortfall===null||
        g.remaining>g.required||g.suggestedStock+g.additionalShortfall>g.remaining))
      throw conflict('invalid_demand_snapshot');
  }
  for(const key of d.unlinkedLineIds){
    if(seen.has(key)||!lines.has(key))throw conflict('invalid_demand_snapshot');seen.add(key);
  }
  if(seen.size!==lines.size||d.state==='unavailable'&&d.groups.length||
    d.state==='linked'&&(d.unlinkedLineIds.length||d.groups.some(g=>g.status==='unknown')))
    throw conflict('invalid_demand_snapshot');
}
export function registerFleetDefectPartsRoutes(r:Router,options:{
  enabled?:boolean;auth:Pick<AuthService,'authenticate'>;provider?:DefectPartsHttpProvider
}){
  if(options.enabled!==true||!options.provider)return;
  const {auth,provider}=options;
  const root='/api/fleet/organizations/:orgId/vehicles/:vehicleId/defect-sheets/:sheetId/parts';
  async function fence(c:AuthedCtx,t:string,a:AuthUser,s:Scope,v:string,operation:Operation){
    const fresh=await authenticate(auth,c,t);
    if(!sameActor(a,fresh)||await provider.canDisclose(fresh,t,s,v,operation)!==true)throw forbidden();
    if(!sameActor(a,await authenticate(auth,c,t)))throw forbidden();
  }
  r.post(root+'/preview',true,async(c:AuthedCtx)=>{
    const t=bearer(c),actor=await authenticate(auth,c,t);bodyLimit(c);
    const input=parse(readInput,c.body),s=scope(c,input.expectedRevision);
    if(new Set(input.selections.map(l=>l.lineId)).size!==input.selections.length)throw bad('duplicate_line');
    const result=response(readResult,await provider.read(actor,t,s,structuredClone(input)));
    validateRead(result,actor,s,input);
    await fence(c,t,actor,s,result.fence,'read');
    return {organizationId:s.organizationId,vehicleId:s.vehicleId,sheetId:s.sheetId,
      revision:s.revision,canRequestReview:result.canRequestReview,projection:result.projection,demand:result.demand};
  });
  if(provider.issue&&provider.canDiscloseIssue)r.post(root+'/intent',true,async(c:AuthedCtx)=>{
    const t=bearer(c),actor=await authenticate(auth,c,t);bodyLimit(c);
    const input=parse(issueInput,c.body),s=scope(c,input.expectedRevision);
    const result=response(issueResult,await provider.issue!(actor,t,s,structuredClone(input)));
    if(result.actorId!==actor.id||result.organizationId!==s.organizationId||result.vehicleId!==s.vehicleId||
      result.sheetId!==s.sheetId||result.revision!==s.revision||result.requestId!==input.requestId)
      throw forbidden();
    const fresh=await authenticate(auth,c,t);
    if(!sameActor(actor,fresh)||await provider.canDiscloseIssue!(fresh,t,s,structuredClone(input),result.intentId,result.fence)!==true)
      throw forbidden();
    if(!sameActor(actor,await authenticate(auth,c,t)))throw forbidden();
    return {intentId:result.intentId,requestId:result.requestId};
  });
  r.post(root+'/evidence',true,async(c:AuthedCtx)=>{
    const t=bearer(c),actor=await authenticate(auth,c,t);bodyLimit(c);
    const input=parse(writeInput,c.body),s=scope(c,input.expectedRevision);
    const result=response(receipt,await provider.append(actor,t,s,structuredClone(input)));
    if(result.actorId!==actor.id||result.organizationId!==s.organizationId||result.vehicleId!==s.vehicleId||
      result.sheetId!==s.sheetId||result.revision!==s.revision||result.requestId!==input.requestId)
      throw new Error('evidence_receipt_scope_mismatch');
    // Failure after commit does not undo the append. Client must retain
    // original request key and resolve through authorized exact replay.
    await fence(c,t,actor,s,result.fence,'append');
    return {sheetId:s.sheetId,revision:s.revision,requestId:result.requestId,eventId:result.eventId,replayed:result.replayed};
  });
  if(provider.receipts)r.post(root+'/receipts',true,async(c:AuthedCtx)=>{
    const t=bearer(c),actor=await authenticate(auth,c,t);bodyLimit(c);
    const input=parse(receiptInput,c.body),s=scope(c,input.expectedRevision);
    const result=response(receiptPage,await provider.receipts!(actor,t,s,structuredClone(input)));
    if(result.actorId!==actor.id||result.organizationId!==s.organizationId||result.vehicleId!==s.vehicleId||
      result.sheetId!==s.sheetId||result.revision!==s.revision)throw forbidden();
    const items=result.items;
    if(items.some(i=>i.sheetId!==s.sheetId||i.revision!==s.revision)||
      new Set(items.map(i=>i.eventId)).size!==items.length||new Set(items.map(i=>i.requestId)).size!==items.length||
      result.observation!==(items.length?'observed':'not_observed')||
      (result.nextBeforeEventId!==null&&(items.length!==20||result.nextBeforeEventId!==items[19].eventId))||
      ('requestId' in input&&(items.length>1||items.some(i=>i.requestId!==input.requestId)||result.nextBeforeEventId!==null)))
      throw new Error('invalid_receipt_page');
    await fence(c,t,actor,s,result.fence,'receipt');
    return {sheetId:s.sheetId,revision:s.revision,items,nextBeforeEventId:result.nextBeforeEventId,
      observation:result.observation};
  });
}
