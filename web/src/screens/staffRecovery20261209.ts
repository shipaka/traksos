// Read-only recovery and display helpers for staff workspaces (#432, stage 26).
export const uncertainStaffWrite = 'Результат действия не подтверждён. Проверяем актуальные данные. Не повторяйте действие, пока не сверите состояние.';
export function staffDate(value:string):string {
  const d=new Date(value);
  return Number.isFinite(d.getTime())?d.toLocaleDateString('ru-RU'):'Дата не подтверждена';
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
