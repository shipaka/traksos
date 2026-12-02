export type TariffDecision='approve'|'revoke';
export type TariffReviewKey=Readonly<{settingsAuditId:string;pricingDigest:string;lastDecisionId:string|null}>;
export type TariffReview=Readonly<{kind:'review';review:TariffReviewKey;status:'unapproved'|'recorded'|'stale'|'revoked';
  prices:readonly Readonly<{specialty:string;total:number}>[];canApprove:boolean;canRevoke:boolean}>;
export type AdminTariffGrant=Readonly<{actorId:string;sessionMarker:string;generation:string}>;
const record=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const audit=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v)&&BigInt(v)<=9223372036854775807n;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export function grantKey(g:AdminTariffGrant|null):string|null{
  return g&&uuid(g.actorId)&&typeof g.sessionMarker==='string'&&!!g.sessionMarker&&typeof g.generation==='string'&&!!g.generation
    ?JSON.stringify([g.actorId,g.sessionMarker,g.generation]):null;
}
export function decodeTariffReview(raw:unknown):TariffReview|null{
  if(!record(raw)||!exact(raw,['kind','review','status','prices','canApprove','canRevoke'])||raw.kind!=='review'||
    !record(raw.review)||!exact(raw.review,['settingsAuditId','pricingDigest','lastDecisionId'])||
    !audit(raw.review.settingsAuditId)||typeof raw.review.pricingDigest!=='string'||!/^[a-f0-9]{64}$/.test(raw.review.pricingDigest)||
    !(raw.review.lastDecisionId===null||audit(raw.review.lastDecisionId))||
    !(raw.status==='unapproved'||raw.status==='recorded'||raw.status==='stale'||raw.status==='revoked')||
    !Array.isArray(raw.prices)||raw.prices.length>128||typeof raw.canApprove!=='boolean'||typeof raw.canRevoke!=='boolean')return null;
  const prices:{specialty:string;total:number}[]=[],seen=new Set<string>();
  for(const p of raw.prices){
    if(!record(p)||!exact(p,['specialty','total'])||typeof p.specialty!=='string'||!/^[a-z][a-z0-9_-]{0,63}$/.test(p.specialty)||
       ['constructor','prototype','__proto__','consult','tow'].includes(p.specialty)||seen.has(p.specialty)||
       typeof p.total!=='number'||!Number.isSafeInteger(p.total)||p.total<=0||p.total>2147483647)return null;
    seen.add(p.specialty);prices.push(Object.freeze({specialty:p.specialty,total:p.total}));
  }
  if((raw.status==='unapproved')!==(raw.review.lastDecisionId===null)||
    raw.canRevoke!==(raw.status==='recorded'||raw.status==='stale')||
    raw.canApprove!==(prices.length>0&&raw.status!=='recorded'))return null;
  if(raw.status==='recorded'&&(!raw.review.lastDecisionId||BigInt(raw.review.lastDecisionId)<=BigInt(raw.review.settingsAuditId)))return null;
  return Object.freeze({kind:'review',review:Object.freeze({settingsAuditId:raw.review.settingsAuditId,pricingDigest:raw.review.pricingDigest,lastDecisionId:raw.review.lastDecisionId}),
    status:raw.status,prices:Object.freeze(prices),canApprove:raw.canApprove,canRevoke:raw.canRevoke});
}
export function decisionKey(grant:AdminTariffGrant|null,review:TariffReview|null,decision:TariffDecision):string|null{
  const g=grantKey(grant);
  return g&&review&&(decision==='approve'?review.canApprove:decision==='revoke'&&review.canRevoke)?JSON.stringify([g,review,decision]):null;
}
export function recordedDecision(raw:unknown,review:TariffReview,decision:TariffDecision):boolean{
  if(!record(raw)||!exact(raw,['kind','decision','revision'])||raw.kind!=='recorded'||raw.decision!==decision||
     typeof raw.revision!=='string'||!raw.revision.startsWith('consult-audit:'))return false;
  const id=raw.revision.slice('consult-audit:'.length);
  return audit(id)&&BigInt(id)>BigInt(review.review.settingsAuditId)&&
    (review.review.lastDecisionId===null||BigInt(id)>BigInt(review.review.lastDecisionId));
}
