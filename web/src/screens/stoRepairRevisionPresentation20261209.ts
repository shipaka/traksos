import {parseKopecks,type EstimateDraft,type EstimateAmounts} from './stoRepairRevisionActions.ts';
type RevisionLike=EstimateAmounts&{version:number;status:string;total:number;netWork:number;netParts:number;reason:string|null;submittedAt:string;decidedAt:string|null};
export function sameRepairRevision(a:RevisionLike,b:RevisionLike):boolean{
  return a.version===b.version&&a.status===b.status&&a.work===b.work&&a.parts===b.parts&&a.workDiscount===b.workDiscount&&a.partsDiscount===b.partsDiscount&&a.netWork===b.netWork&&a.netParts===b.netParts&&a.total===b.total&&a.reason===b.reason&&Date.parse(a.submittedAt)===Date.parse(b.submittedAt)&&(a.decidedAt===null?b.decidedAt===null:b.decidedAt!==null&&Date.parse(a.decidedAt)===Date.parse(b.decidedAt));
}
export function reportIsCurrent(work:{readyAt:string;works:string[]}|null,report:{readyAt:string;works:string[];matchesCurrentWork:boolean}|null):boolean{
  return !!work&&!!report&&report.matchesCurrentWork&&Date.parse(work.readyAt)===Date.parse(report.readyAt)&&work.works.length===report.works.length&&work.works.every((v,i)=>v===report.works[i]);
}
export function submittedRepairMatches(r:RevisionLike,a:{expectedVersion:number;amounts:EstimateAmounts;reason?:string}):boolean{
  return r.status==='sent'&&r.version===a.expectedVersion+1&&r.work===a.amounts.work&&r.parts===a.amounts.parts&&r.workDiscount===a.amounts.workDiscount&&r.partsDiscount===a.amounts.partsDiscount&&r.reason===(a.reason||null);
}
export function repairDraftErrors(d:EstimateDraft):Partial<Record<keyof EstimateAmounts,string>>{
  const errors:Partial<Record<keyof EstimateAmounts,string>>={},a:Partial<EstimateAmounts>={};
  for(const key of ['work','parts','workDiscount','partsDiscount'] as const){try{a[key]=parseKopecks(d[key]);}catch{errors[key]='Введите неотрицательную сумму с точностью до копеек.';}}
  if(a.workDiscount!==undefined&&a.work!==undefined&&a.workDiscount>a.work)errors.workDiscount='Скидка не может превышать стоимость работ.';
  if(a.partsDiscount!==undefined&&a.parts!==undefined&&a.partsDiscount>a.parts)errors.partsDiscount='Скидка не может превышать стоимость запчастей.';
  return errors;
}
export function repairDraftFromRevision(r:EstimateAmounts):EstimateDraft{
  const decimal=(n:number)=>Math.floor(n/100)+','+String(n%100).padStart(2,'0');
  return {work:decimal(r.work),parts:decimal(r.parts),workDiscount:decimal(r.workDiscount),partsDiscount:decimal(r.partsDiscount),reason:''};
}
export function repairTime(value:string):string{return new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';}
