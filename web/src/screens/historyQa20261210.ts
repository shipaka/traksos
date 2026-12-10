// Restore presentation state on browser Back, never server snapshots or credentials.
export const invoiceStates=['all','to_pay','unpaid','awaiting','paid','disputed'] as const;
export type InvoiceState=typeof invoiceStates[number];
export function invoiceState(value:unknown):InvoiceState {
  return invoiceStates.includes(value as InvoiceState)?value as InvoiceState:'all';
}
export function normalizedOrderNumber(value:string):string|null {
  const clean=value.trim().replace(/^№\s*/u,'').replace(/\s+/gu,'');
  if(!clean)return value.trim()===''?'':null;
  return /^[0-9]{1,10}$/.test(clean)&&Number(clean)>0&&Number(clean)<=2147483647?clean:null;
}
export function vehicleHistoryKey(row:{id?:unknown;vehicle_id?:unknown}):string {
  return typeof row.vehicle_id==='string'&&row.vehicle_id.trim()?'vehicle:'+row.vehicle_id:'unlinked:'+String(row.id);
}
export function invoiceDraft(value:unknown):string {
  return typeof value==='string'&&/^[1-9]\d{0,14}$/.test(value)?'Вопрос по счёту СТО №'+value+'.\n':'';
}
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function restoredCursors(value:unknown):(string|null)[] {
  return Array.isArray(value)&&value.length>=1&&value.length<=1000&&value[0]===null&&
    value.slice(1).every(x=>typeof x==='string'&&uuid.test(x))&&new Set(value).size===value.length?value:[null];
}
export function restoredPage(value:unknown):number {
  return typeof value==='number'&&Number.isInteger(value)&&value>=1&&value<=100000?value:1;
}
type Entry={scope:string;route:string;values:Record<string,unknown>};
export function readEntry(state:unknown,scope:string,route:string):Record<string,unknown> {
  const entry=(state as {qa16Return?:Entry}|null)?.qa16Return;
  return entry?.scope===scope&&entry.route===route&&entry.values&&typeof entry.values==='object'&&!Array.isArray(entry.values)?entry.values:{};
}
export function readReturn(scope:string,route:string,key:string):unknown {
  if(typeof window==='undefined'||location.hash.split('?')[0]!==route)return undefined;
  return readEntry(history.state,scope,route)[key];
}
export function writeReturn(scope:string,route:string,key:string,value:unknown) {
  if(typeof window==='undefined'||location.hash.split('?')[0]!==route)return;
  try {
    const current=history.state;
    const values=readEntry(current,scope,route);
    history.replaceState({...current,qa16Return:{scope,route,values:{...values,[key]:value}}},'');
  }catch{/* Navigation is still available when browser history storage is denied. */}
}
export function restoredObject(value:unknown):Record<string,unknown> {
  return value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
}
export function focusReturnedLink(id:string|null,heading:HTMLElement|null) {
  const target=id?document.getElementById(id):null;
  (target??heading)?.focus({preventScroll:true});
  (target??heading)?.scrollIntoView({block:'nearest'});
}
