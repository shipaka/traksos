export const documentReviewPath='/api/admin/tochka-document-review';
export const invoiceReviewLabels={
  issuance_unknown:'Результат выставления не подтверждён',
  issuance_in_progress:'Запрос выставления в процессе или ожидает проверки',
  same_order_amount:'Несколько счетов на одинаковую сумму по одной заявке',
} as const;
type Reason=keyof typeof invoiceReviewLabels;
export type InvoiceReviewItem={paymentId:string;orderId:string;createdAt:string;reasons:Reason[]};
export type InvoiceReviewList={localListTruncated:boolean;items:InvoiceReviewItem[]};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&uuid.test(v);

export function documentReviewEnabled(value:unknown){
  return object(value)&&Object.keys(value).length===1&&value.enabled===true;
}

export function decodeInvoiceReviewList(value:unknown):InvoiceReviewList{
  if(!object(value)||value.source!=='tochka_local_invoice_journal'||value.coverage!=='partial'||
    value.confirmedDuplicate!==false||value.settlementConfirmed!==false||value.automaticResolution!==false||
    typeof value.localListTruncated!=='boolean'||!Array.isArray(value.items)||value.items.length>200)
    throw new Error('Некорректный ответ проверки счетов');
  const seen=new Set<string>(),items:InvoiceReviewItem[]=[];
  for(const item of value.items){
    if(!object(item)||!id(item.paymentId)||!id(item.orderId)||seen.has(item.paymentId)||
      typeof item.createdAt!=='string'||!Number.isFinite(Date.parse(item.createdAt))||
      !Array.isArray(item.reasons)||item.reasons.length<1||item.reasons.length>3||
      item.reasons.some(r=>typeof r!=='string'||!Object.hasOwn(invoiceReviewLabels,r))||
      new Set(item.reasons).size!==item.reasons.length||
      (item.reasons.includes('issuance_unknown')&&item.reasons.includes('issuance_in_progress')))
      throw new Error('Некорректная запись проверки счетов');
    seen.add(item.paymentId);
    items.push({paymentId:item.paymentId,orderId:item.orderId,createdAt:item.createdAt,reasons:item.reasons as Reason[]});
  }
  return {localListTruncated:value.localListTruncated,items};
}
