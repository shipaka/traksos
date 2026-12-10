// UI-only presentation rules. Monetary writes remain on the existing API.
export function pointsLimitMinor(value:string):number|null|undefined {
  const clean=value.trim();
  if(!clean)return null;
  if(!/^\d+(?:[,.]\d{1,2})?$/.test(clean))return undefined;
  const [whole,fraction='']=clean.split(/[,.]/);
  const minor=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  return Number.isSafeInteger(minor)&&minor>=0?minor:undefined;
}
export function questionTextValid(text:string):boolean {
  return text.trim().length>=3&&text.length<=2000;
}
export function invoiceMoscowDay(value:unknown):string {
  if(typeof value!=='string')return 'Дата уточняется';
  if(!/^\d{4}-\d{2}-\d{2}T/.test(value)||!/(?:Z|[+-]\d{2}:\d{2})$/i.test(value))return 'Дата уточняется';
  const date=new Date(value);
  return Number.isFinite(date.getTime())?date.toLocaleDateString('ru-RU',{day:'numeric',month:'long',timeZone:'Europe/Moscow'})+' МСК':'Дата уточняется';
}
export function findLedgerTicket(rows:unknown,entryId:number):string|null {
  if(!Array.isArray(rows))return null;
  const row=rows.find(x=>x&&String(x.id)===String(entryId));
  return row&&row.ticket_id!=null&&String(row.ticket_id).trim()?String(row.ticket_id):null;
}
export function financeRefreshEvent(event:{type?:string}):boolean {
  return event.type==='balance'||event.type==='order'||event.type==='connection_restored';
}
