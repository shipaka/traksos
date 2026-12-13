// Tab-local recovery metadata only, never raw report text or phone.
export type ReportPending={requestId:string;fingerprint:string};
const key=(scope:string)=>'traksos.devReport.pending:'+scope;
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function readReportPending(scope:string):ReportPending|null{
 try{
  const raw=sessionStorage.getItem(key(scope));
  if(!raw)return null;
  const p=JSON.parse(raw);
  if(p&&typeof p.requestId==='string'&&uuid.test(p.requestId)&&typeof p.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(p.fingerprint))
    return {requestId:p.requestId,fingerprint:p.fingerprint};
  return null;
 }catch{return null;}
}
export async function makeReportPending(intent:unknown,previous:ReportPending|null):Promise<ReportPending>{
 if(!globalThis.crypto?.subtle||!globalThis.crypto?.randomUUID)throw Error('Для восстановления номера требуется защищённое подключение.');
 const requestId=previous?.requestId??crypto.randomUUID();
 const bytes=new TextEncoder().encode(JSON.stringify([requestId,intent]));
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(previous&&fingerprint!==previous.fingerprint)throw Error('Для повтора укажите прежние телефон, категорию и описание. Сначала можно проверить квитанцию.');
 return {requestId,fingerprint};
}
export function keepReportPending(scope:string,p:ReportPending){
 sessionStorage.setItem(key(scope),JSON.stringify(p));
 if(readReportPending(scope)?.requestId!==p.requestId)throw Error('Не удалось сохранить номер операции; запрос не отправлен.');
}
export function clearReportPending(scope:string,id:string){
 try{if(readReportPending(scope)?.requestId===id)sessionStorage.removeItem(key(scope));}catch{/* same receipt can still be fetched */}
}
