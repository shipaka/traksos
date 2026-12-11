export function ledgerPeriodError(from:string,until:string):string {
  const civil=(s:string)=>{
    if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<'1900-01-01'||s>'9999-12-30')return NaN;
    const n=Date.parse(s+'T00:00:00Z');
    return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s?n:NaN;
  };
  const span=civil(until)-civil(from);
  if(!Number.isFinite(span))return 'Укажите две действительные даты.';
  if(span<86400000)return 'Дата окончания должна быть позже даты начала.';
  if(span>366*86400000)return 'Период не должен превышать 366 дней.';
  return '';
}
export function moscowObservationTime(value:unknown):string {
  if(typeof value!=='string'||!value.trim()||!Number.isFinite(Date.parse(value)))return 'Время не подтверждено';
  return new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
}
export function isNextLedgerVersion(previous:number,next:number):boolean {
  return Number.isSafeInteger(previous)&&previous>=0&&Number.isSafeInteger(next)&&next===previous+1;
}
