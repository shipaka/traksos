// Read-only recovery and display helpers for staff workspaces (#432, stage 26).
export const uncertainStaffWrite = 'Результат действия не подтверждён. Проверяем актуальные данные. Не повторяйте действие, пока не сверите состояние.';
export function staffDate(value:string):string {
  const d=new Date(value);
  return Number.isFinite(d.getTime())?d.toLocaleDateString('ru-RU'):'Дата не подтверждена';
}
const staffDeadlineInMoscow=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',year:'numeric',
  hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export function staffInvitationDeadline(value:unknown):string {
  if(typeof value!=='string'||!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value))return 'Срок приглашения не подтверждён';
  const d=new Date(value);
  return Number.isFinite(d.getTime())?'Действует до '+staffDeadlineInMoscow.format(d)+' МСК':'Срок приглашения не подтверждён';
}
export function staffCount(value:unknown):boolean {
  return typeof value==='string'&&/^[0-9]{1,30}$/.test(value);
}
export function staffPeriod(value:unknown):boolean {
  if(!value||typeof value!=='object')return false;
  const {from,to}=value as {from?:unknown;to?:unknown};
  if(typeof from!=='string'||typeof to!=='string')return false;
  const a=Date.parse(from),b=Date.parse(to);
  return Number.isFinite(a)&&Number.isFinite(b)&&a<b;
}
export const staffAccountingExtra=['platformCredits','platformDebits','platformEntries','clientPaymentEntries','clientRefundEntries'] as const;
export function partialStaffAccounting(data:Record<string,string|null>):boolean {
  return staffAccountingExtra.some(k=>data[k]==null);
}

/** Privacy-suppressed values are deliberately not reconstructed from the total. */
export function staffAnalystBreakdownConsistent(data:Record<string,string|null>):boolean {
  const counts=[data.orders,data.completedOrders,data.unfulfilledOrders,data.otherOrders];
  if(counts.some(value=>value!==null&&!staffCount(value)))return false;
  if(counts.some(value=>value===null))return true;
  const [total,completed,unfulfilled,other]=counts.map(value=>BigInt(value!));
  return total===completed+unfulfilled+other;
}
