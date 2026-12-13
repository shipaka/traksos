export type InsurancePending={key:string;hash:string};
const prefix='traksos.insurance.message.pending:';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function readInsurancePending(scope:string):InsurancePending|null{
  try{
    const p=JSON.parse(sessionStorage.getItem(prefix+scope)??'null');
    return p&&typeof p.key==='string'&&uuid.test(p.key)&&typeof p.hash==='string'&&/^[a-f0-9]{64}$/.test(p.hash)?
      {key:p.key,hash:p.hash}:null;
  }catch{return null;}
}
export async function insuranceMessageHash(key:string,text:string){
  if(!globalThis.crypto?.subtle)throw new Error('Восстановление не поддерживается.');
  const bytes=new TextEncoder().encode(JSON.stringify([key,text.trim()]));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export function keepInsurancePending(scope:string,p:InsurancePending){
  sessionStorage.setItem(prefix+scope,JSON.stringify(p));
  if(readInsurancePending(scope)?.key!==p.key)throw new Error('Попытка не сохранилась.');
}
export function clearInsurancePending(scope:string,key:string){
  try{if(readInsurancePending(scope)?.key===key)sessionStorage.removeItem(prefix+scope);}catch{/* current transcript remains authoritative */}
}
