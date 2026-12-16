// Same-tab recovery metadata: do not store the raw reason or amount.
export type BonusPending={requestId:string;fingerprint:string};
const key=(scope:string)=>'traksos.adminBonus.pending:'+scope;
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export function readBonusPending(scope:string):BonusPending|null{
 const raw=sessionStorage.getItem(key(scope));
 if(raw===null)return null;
 const p=JSON.parse(raw);
 if(!p||typeof p.requestId!=='string'||!uuid.test(p.requestId)||typeof p.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(p.fingerprint))
   throw Error('Номер прежней операции повреждён; новую запись не отправляем.');
 return {requestId:p.requestId,fingerprint:p.fingerprint};
}
export async function makeBonusPending(intent:unknown,previous:BonusPending|null):Promise<BonusPending>{
 if(!globalThis.crypto?.subtle||!globalThis.crypto?.randomUUID)throw Error('Для безопасной операции требуется защищённое подключение.');
 const requestId=previous?.requestId??crypto.randomUUID();
 const bytes=new TextEncoder().encode(JSON.stringify([requestId,intent]));
 const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 if(previous&&fingerprint!==previous.fingerprint)throw Error('Для повтора укажите ту же сумму, направление и причину.');
 return {requestId,fingerprint};
}
export function keepBonusPending(scope:string,p:BonusPending){
 const old=readBonusPending(scope);
 if(old&&(old.requestId!==p.requestId||old.fingerprint!==p.fingerprint))throw Error('Сначала проверьте прежнюю операцию.');
 sessionStorage.setItem(key(scope),JSON.stringify(p));
 if(readBonusPending(scope)?.requestId!==p.requestId)throw Error('Не удалось сохранить номер операции; запрос не отправлен.');
}
export function clearBonusPending(scope:string,id:string){
 if(readBonusPending(scope)?.requestId===id)sessionStorage.removeItem(key(scope));
}
