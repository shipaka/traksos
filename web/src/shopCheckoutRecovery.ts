export type PendingCheckout={key:string;fingerprint:string};
const keyPattern=/^shop-[0-9a-f]{32}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const pendingStorageKey=(owner:string)=>'traksos.shop.pending.v1:'+owner;
export function readPendingCheckout(storage:Pick<Storage,'getItem'>,owner:string):PendingCheckout|null{
  const raw=storage.getItem(pendingStorageKey(owner));
  if(raw===null)return null;
  const p=JSON.parse(raw);
  if(!p||!keyPattern.test(p.key)||!/^[0-9a-f]{64}$/.test(p.fingerprint))throw Error('Некорректное сохранённое подтверждение заказа');
  return {key:p.key,fingerprint:p.fingerprint};
}
export function writePendingCheckout(storage:Pick<Storage,'setItem'>,owner:string,pending:PendingCheckout){
  storage.setItem(pendingStorageKey(owner),JSON.stringify(pending));
}
export function clearPendingCheckout(storage:Pick<Storage,'getItem'|'removeItem'>,owner:string,key:string){
  if(readPendingCheckout(storage,owner)?.key===key)storage.removeItem(pendingStorageKey(owner));
}
type Request={items:{productId:string;qty:number}[];delivery:string;address:string|null;orderId:string|null;payment:string;comment:string|null;vehicleId:string|null;garageTrailerId:string|null};
export async function checkoutFingerprint(p:Request){
  const canonical=JSON.stringify({...p,items:[...p.items].sort((a,b)=>a.productId.localeCompare(b.productId)),orderId:p.delivery==='master'?p.orderId:null});
  const digest=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
}
export function newCheckoutKey(){
  return 'shop-'+Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
}
export function matchingReceipt(value:unknown,key:string):{id:string;status:string;items:{productId:string;qty:number}[]}|null{
  if(!value||typeof value!=='object')return null;
  const v=value as {requestKey?:unknown;order?:any};
  const o=v.order;
  if(v.requestKey!==key||!o||typeof o.id!=='string'||!uuid.test(o.id)||
     !['new','confirmed','ready','shipped','done','cancelled'].includes(o.status)||!Array.isArray(o.items)||
     !o.items.length||o.items.length>50||o.items.some((i:any)=>!i||typeof i.productId!=='string'||!uuid.test(i.productId)||!Number.isInteger(i.qty)||i.qty<1||i.qty>99))return null;
  return {id:o.id,status:o.status,items:o.items.map((i:any)=>({productId:i.productId,qty:i.qty}))};
}
export function sameReceiptCart(items:{productId:string;qty:number}[],cart:Record<string,number>){
  return items.length===Object.keys(cart).length&&new Set(items.map(i=>i.productId)).size===items.length&&items.every(i=>cart[i.productId]===i.qty);
}

/** A response explicitly rejecting a first attempt is different from a lost
 * response. Never release a key if any earlier send could have committed. */
export function mayCorrectNewCheckout(reused:boolean,error:unknown):boolean{
  if(reused||!(error instanceof Error))return false;
  const detail=error as Error & {status?:unknown;code?:unknown};
  return detail.status===400&&detail.code==='bad_delivery';
}
