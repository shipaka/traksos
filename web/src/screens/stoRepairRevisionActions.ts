export type EstimateDraft={work:string;parts:string;workDiscount:string;partsDiscount:string;reason:string};
export const emptyEstimate=():EstimateDraft=>({work:'',parts:'0',workDiscount:'0',partsDiscount:'0',reason:''});
export type EstimateAmounts={work:number;parts:number;workDiscount:number;partsDiscount:number};
export type EstimateAction=
  | {kind:'submit';expectedVersion:number;amounts:EstimateAmounts;requestKey:string;reason?:string}
  | {kind:'accept'|'reject'|'withdraw';version:number}
  | {kind:'report'|'approve';version:number;generation:number};

export function parseKopecks(raw:string):number{
  const s=raw.trim().replace(',','.');
  if(!/^\d{1,14}(?:\.\d{1,2})?$/.test(s))throw Error('invalid amount');
  const [whole,fraction='']=s.split('.');
  const n=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  if(!Number.isSafeInteger(n)||n<0)throw Error('invalid amount');
  return n;
}
export function estimateAmounts(d:EstimateDraft):EstimateAmounts{
  const a={work:parseKopecks(d.work),parts:parseKopecks(d.parts),workDiscount:parseKopecks(d.workDiscount),partsDiscount:parseKopecks(d.partsDiscount)};
  if(a.workDiscount>a.work||a.partsDiscount>a.parts||!Number.isSafeInteger(a.work-a.workDiscount+a.parts-a.partsDiscount))
    throw Error('invalid discounts or total');
  return a;
}
export function requestKey():string{
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
}
export function actionRequest(a:EstimateAction):{suffix:string;body:unknown}{
  switch(a.kind){
    case 'submit':return {suffix:'/submit',body:{expectedVersion:a.expectedVersion,amounts:a.amounts,requestKey:a.requestKey,...(a.reason?{reason:a.reason}:{})}};
    case 'accept':case 'reject':return {suffix:'/decide',body:{version:a.version,decision:a.kind==='accept'?'accepted':'rejected'}};
    case 'withdraw':return {suffix:'/withdraw',body:{version:a.version}};
    case 'report':return {suffix:'/report-final',body:{version:a.version,generation:a.generation}};
    case 'approve':return {suffix:'/approve-final',body:{version:a.version,generation:a.generation}};
  }
}
export const actionText={
  submit:'Отправить новую смету',accept:'Принять смету',reject:'Отклонить смету',
  withdraw:'Отозвать смету',report:'Подтвердить выполненные работы',approve:'Окончательно согласовать работы',
} as const;

/** Read-only handoff to the existing invoice form, never a payment or approval. */
export type StoInvoiceHandoff =
  | {kind:'legacy'}
  | {kind:'approved';expectedRevision:number;generation:number;amount:number;partsAmount:number;feeBase:number};

type InvoiceSnapshot = {
  bookingStatus:string; finalState:string;
  revision:null|{version:number;status:string;netWork:number;netParts:number;total:number};
  currentWork:null|{generation:number};
};

/** Only a validated current/history snapshot may reach this projection. */
export function invoiceHandoff(snapshot:InvoiceSnapshot):StoInvoiceHandoff|null {
  if(snapshot.bookingStatus!=='ready')return null;
  if(snapshot.finalState==='no_revision'&&snapshot.revision===null)return {kind:'legacy'};
  const r=snapshot.revision,generation=snapshot.currentWork?.generation;
  if(snapshot.finalState!=='approved'||!r||r.status!=='accepted'||generation===undefined)return null;
  if(![r.version,generation,r.netWork,r.netParts,r.total].every(Number.isSafeInteger)||
    r.version<1||generation<0||r.netWork<0||r.netParts<0||
    r.total!==r.netWork+r.netParts||r.total<100||r.total>100_000_000)return null;
  return {kind:'approved',expectedRevision:r.version,generation,amount:r.total,partsAmount:r.netParts,feeBase:r.netWork};
}
