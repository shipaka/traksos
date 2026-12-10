export type PendingAdminOperation={id:string;fingerprint:string};
const key=(scope:string)=>'traksos.adminPending.v1:'+scope;
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function readPendingAdminOperation(scope:string):PendingAdminOperation|null{
  try{const raw=sessionStorage.getItem(key(scope));if(!raw)return null;const p=JSON.parse(raw);return p&&typeof p.id==='string'&&uuid.test(p.id)&&typeof p.fingerprint==='string'&&/^[0-9a-f]{64}$/.test(p.fingerprint)?{id:p.id,fingerprint:p.fingerprint}:null;}catch{return null;}
}
export async function preparePendingAdminOperation(scope:string,intent:unknown,previous:PendingAdminOperation|null):Promise<PendingAdminOperation>{
  if(!globalThis.crypto?.subtle||!globalThis.crypto?.randomUUID)throw Error('Для безопасной операции требуется защищённое подключение.');
  const bytes=new TextEncoder().encode(JSON.stringify(intent));
  const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const existing=readPendingAdminOperation(scope);
  if(existing&&previous&&existing.id!==previous.id)throw Error('Найдена другая незавершённая операция. Откройте раздел снова.');
  const p=existing??previous;
  if(p&&p.fingerprint!==fingerprint)throw Error('Введите данные первоначального намерения без изменений или сначала проверьте его квитанцию.');
  const pending=p??{id:crypto.randomUUID(),fingerprint};
  try{sessionStorage.setItem(key(scope),JSON.stringify(pending));if(readPendingAdminOperation(scope)?.id!==pending.id)throw Error('storage');}
  catch{throw Error('Не удалось сохранить номер операции для восстановления. Запрос не отправлен.');}
  return pending;
}
export function clearPendingAdminOperation(scope:string,id:string){
  try{if(readPendingAdminOperation(scope)?.id===id)sessionStorage.removeItem(key(scope));}catch{/* confirmed receipt is still recoverable */}
}
