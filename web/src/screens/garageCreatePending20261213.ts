export type GaragePending={requestId:string;fingerprint:string};
export type GarageCreatePayload={brand:string;model?:string;year?:number;plate?:string;trailerPlate?:string;vin?:string|null};
const prefix='traksos.garage.create.pending:';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function readGaragePending(owner:string):GaragePending|null{
  try{
    const p=JSON.parse(sessionStorage.getItem(prefix+owner)??'null');
    return p&&typeof p.requestId==='string'&&uuid.test(p.requestId)&&
      typeof p.fingerprint==='string'&&/^[a-f0-9]{64}$/.test(p.fingerprint)?
      {requestId:p.requestId,fingerprint:p.fingerprint}:null;
  }catch{return null;}
}
export async function garageIntentHash(requestId:string,p:GarageCreatePayload):Promise<string>{
  if(!globalThis.crypto?.subtle)throw new Error('В этой вкладке недоступно безопасное восстановление.');
  const values=[requestId,p.brand,p.model??null,p.year??null,p.plate?.toUpperCase()??null,p.trailerPlate?.toUpperCase()??null];
  const vin=p.vin?.trim().toUpperCase()||null;
  // Existing no-VIN pending receipts must survive an app upgrade.
  const bytes=new TextEncoder().encode(JSON.stringify(vin?[...values,vin]:values));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export function keepGaragePending(owner:string,p:GaragePending){
  sessionStorage.setItem(prefix+owner,JSON.stringify(p));
  if(readGaragePending(owner)?.requestId!==p.requestId)throw new Error('Номер попытки не сохранился.');
}
export function clearGaragePending(owner:string,requestId:string){
  try{if(readGaragePending(owner)?.requestId===requestId)sessionStorage.removeItem(prefix+owner);}catch{/* server receipt remains authoritative */}
}
