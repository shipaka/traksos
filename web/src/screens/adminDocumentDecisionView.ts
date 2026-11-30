import {invoiceReviewLabels} from './adminDocumentReviewView.ts';

export const decisionLabels={
  investigate:'Продолжить проверку',
  reviewed_local:'Локальные данные проверены',
  escalate_bank:'Требуется проверка банка',
} as const;
export type Decision=keyof typeof decisionLabels;
type Reason=keyof typeof invoiceReviewLabels;
export type DecisionInput={requestId:string;evidenceVersion:string;expectedLastDecisionId:string|null;decision:Decision};
export type DecisionRow={id:string;actorId:string|null;createdAt:string;requestId:string;evidenceVersion:string;decision:Decision};
export type DecisionHistory={paymentId:string;reasons:Reason[];evidenceVersion:string|null;groupTruncated:boolean;latestDecisionId:string|null;history:DecisionRow[];historyTruncated:boolean};
export type PendingDecision={paymentId:string;actorId:string;input:DecisionInput};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
const eventId=(v:unknown):v is string=>typeof v==='string'&&/^[1-9][0-9]{0,18}$/.test(v);
const decision=(v:unknown):v is Decision=>typeof v==='string'&&Object.hasOwn(decisionLabels,v);
function invalid():never{throw new Error('Некорректный ответ истории проверки');}
function boundaries(v:unknown):v is Record<string,unknown>{
  return object(v)&&v.coverage==='partial'&&v.automaticResolution===false&&v.settlementConfirmed===false;
}
function row(v:unknown):DecisionRow{
  if(!object(v)||!eventId(v.id)||(v.actorId!==null&&!uuid(v.actorId))||!uuid(v.requestId)||
    !digest(v.evidenceVersion)||!decision(v.decision)||typeof v.createdAt!=='string'||!Number.isFinite(Date.parse(v.createdAt)))return invalid();
  return {id:v.id,actorId:v.actorId as string|null,createdAt:v.createdAt,requestId:v.requestId,evidenceVersion:v.evidenceVersion,decision:v.decision};
}
export function decodeDecisionHistory(v:unknown,paymentId:string):DecisionHistory{
  if(!uuid(paymentId)||!boundaries(v)||v.paymentId!==paymentId||typeof v.groupTruncated!=='boolean'||
    (v.groupTruncated?v.evidenceVersion!==null:!digest(v.evidenceVersion))||
    (v.latestDecisionId!==null&&!eventId(v.latestDecisionId))||typeof v.historyTruncated!=='boolean'||
    !Array.isArray(v.history)||v.history.length>100||!Array.isArray(v.reasons)||v.reasons.length>3||
    v.reasons.some(r=>typeof r!=='string'||!Object.hasOwn(invoiceReviewLabels,r))||
    new Set(v.reasons).size!==v.reasons.length||
    (v.reasons.includes('issuance_unknown')&&v.reasons.includes('issuance_in_progress')))return invalid();
  const history=v.history.map(row);
  if((history[0]?.id??null)!==v.latestDecisionId||
    history.some((r,i)=>i>0&&BigInt(history[i-1].id)<=BigInt(r.id))||
    new Set(history.map(r=>r.requestId)).size!==history.length||
    (v.historyTruncated&&!history.length))return invalid();
  return {paymentId,reasons:v.reasons as Reason[],evidenceVersion:v.evidenceVersion as string|null,
    groupTruncated:v.groupTruncated,latestDecisionId:v.latestDecisionId as string|null,history,historyTruncated:v.historyTruncated};
}
export function makePendingDecision(h:DecisionHistory,actorId:string,choice:Decision,requestId:string):PendingDecision{
  if(!uuid(h.paymentId)||!uuid(actorId)||!uuid(requestId)||!decision(choice)||h.groupTruncated||
    !digest(h.evidenceVersion)||!h.reasons.length)return invalid();
  return {paymentId:h.paymentId,actorId,input:{requestId,evidenceVersion:h.evidenceVersion,expectedLastDecisionId:h.latestDecisionId,decision:choice}};
}
export function matchesPending(row:DecisionRow,p:PendingDecision){
  return row.actorId===p.actorId&&row.requestId===p.input.requestId&&row.evidenceVersion===p.input.evidenceVersion&&row.decision===p.input.decision;
}
export function decodeDecisionReceipt(v:unknown,p:PendingDecision):DecisionRow{
  if(!boundaries(v)||typeof v.replayed!=='boolean')return invalid();
  const receipt=row(v.decision);
  if(!matchesPending(receipt,p))return invalid();
  return receipt;
}
