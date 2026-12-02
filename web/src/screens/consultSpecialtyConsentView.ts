import {visibleQuote,sameQuoteContext,type QuoteLease} from './consultSpecialtyQuoteView.ts';
import {type ReviewedTerms,type ReceiptScope,type ConsentOutcome} from './consultSpecialtyConsentFlow.ts';

/** Parent-owned presentation of canonical complete terms, not an authority provider. */
export type ReceiptGrant=Readonly<{scope:ReceiptScope;sessionMarker:string;generation:string}>;
export type ReviewPresentation=Readonly<{
  terms:ReviewedTerms;lease:QuoteLease;skewMs:number;
  specialtyLabel:string;vehicleLabel:string;description:string;paymentLabel:string;offerLabel:string;
}>;
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const label=(s:unknown,n:number):s is string=>typeof s==='string'&&!!s.trim()&&s.length<=n;
export function receiptKey(g:ReceiptGrant|null):string|null{
  return g&&uuid(g.scope.actorId)&&uuid(g.scope.clientId)&&label(g.sessionMarker,256)&&label(g.generation,256)
    ?JSON.stringify([g.scope.actorId,g.scope.clientId,g.sessionMarker,g.generation]):null;
}
export function liveReceipt(a:ReceiptGrant|null,b:ReceiptGrant|null):boolean{
  const k=receiptKey(a);return k!==null&&k===receiptKey(b);
}
/** Binds the checkbox to the exact visible terms, quote and live form. The
 * independent parent must ensure these labels reflect all canonical terms. */
export function reviewKey(r:ReviewPresentation|null,g:ReceiptGrant|null,wall:number,mono:number):string|null{
  if(!r||!g||!receiptKey(g))return null;
  const t=r.terms,q=visibleQuote(r.lease,t.context,wall,mono,r.skewMs);
  if(!q||t.approved!==true||t.quoteId!==q.quoteId||!label(t.termsRevision,128)||
     t.scope.actorId!==g.scope.actorId||t.scope.clientId!==g.scope.clientId||
     t.context.actorId!==g.scope.actorId||t.context.sessionMarker!==g.sessionMarker||t.context.generation!==g.generation||
     !sameQuoteContext(t.context,r.lease.context)||
     !label(r.specialtyLabel,100)||!label(r.vehicleLabel,200)||!label(r.description,4000)||
     !label(r.paymentLabel,500)||!label(r.offerLabel,500))return null;
  return JSON.stringify([receiptKey(g),t.termsRevision,q.quoteId,q.vehicleId,q.specialty,q.tariffRevision,q.total,
    q.issuedAt,q.expiresAt,r.lease.wallReceived,r.lease.monoReceived,r.lease.monoDeadline,r.skewMs,
    r.specialtyLabel,r.vehicleLabel,r.description,r.paymentLabel,r.offerLabel]);
}
export function liveReview(a:ReviewPresentation|null,b:ReviewPresentation|null,g:ReceiptGrant|null,wall:number,mono:number):boolean{
  const k=reviewKey(a,g,wall,mono);return k!==null&&k===reviewKey(b,g,wall,mono);
}
export function consentNotice(result:ConsentOutcome):string{
  switch(result.kind){
    case 'recorded':return 'Создание заявки подтверждено сервером. Это не подтверждение оплаты или назначения мастера.';
    case 'blocked':return 'Действие недоступно. Проверьте результат предыдущего обращения перед новой попыткой.';
    default:return 'Результат не подтверждён. Не создавайте повторную заявку; проверьте результат отдельно.';
  }
}
