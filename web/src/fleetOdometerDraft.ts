// Explicit offline outbox for one pending odometer submission per browser session.
// Same encryption pattern as orderDraft, separate key domain. No auto-dispatch,
// no cached grants, no plaintext photo in localStorage. The bearer is already
// stored by the application; encryption is NOT protection against same-origin XSS.
import {makeOdometerSubmission,odometerUuid,type OdometerSubmission} from './screens/fleetOdometerView.ts';
export const ODOMETER_DRAFT_KEY='traksos.savedOdometerDraft.v1';
export const ODOMETER_DRAFT_MAX_AGE=48*60*60*1000;
type StorageLike=Pick<Storage,'getItem'|'setItem'|'removeItem'>;
export type DraftScope={actorId:string;ownerId:string;vehicleId:string};
type Stored={version:1;savedAt:number;nonce:string;ciphertext:string};
type Plain={scope:DraftScope;payload:OdometerSubmission;savedAt:number};
const enc=new TextEncoder(),dec=new TextDecoder();
const validScope=(s:DraftScope)=>odometerUuid(s.actorId)&&odometerUuid(s.ownerId)&&odometerUuid(s.vehicleId);
const sameScope=(a:DraftScope,b:DraftScope)=>a.actorId===b.actorId&&a.ownerId===b.ownerId&&a.vehicleId===b.vehicleId;
const samePayload=(a:OdometerSubmission,b:OdometerSubmission)=>a.requestKey===b.requestKey&&a.observedAt===b.observedAt&&a.value===b.value&&a.unit===b.unit&&a.photo===b.photo;
const b64=(b:Uint8Array)=>{
  let text='';for(let i=0;i<b.length;i+=8192)text+=String.fromCharCode(...b.subarray(i,i+8192));return btoa(text);
};
const unb64=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
const maxCipher=2_600_000;
async function key(token:string,webCrypto:Crypto){
  if(!token||!webCrypto?.subtle)throw Error('Защищённое локальное сохранение недоступно');
  const hash=await webCrypto.subtle.digest('SHA-256',enc.encode('TrakSOS-odometer-draft-v1:'+token));
  return webCrypto.subtle.importKey('raw',hash,'AES-GCM',false,['encrypt','decrypt']);
}
const aad=(savedAt:number)=>enc.encode('traksos-odometer-v1:'+savedAt);
function envelope(raw:string,now:number):Stored|null{
  if(raw.length>maxCipher+300)return null;
  try{
    const v=JSON.parse(raw);
    if(v?.version!==1||!Number.isSafeInteger(v.savedAt)||v.savedAt>now||
      now-v.savedAt>ODOMETER_DRAFT_MAX_AGE||typeof v.nonce!=='string'||v.nonce.length!==16||
      typeof v.ciphertext!=='string'||v.ciphertext.length>maxCipher)return null;
    return v;
  }catch{return null;}
}
async function unpack(raw:string,token:string,now:number,webCrypto:Crypto):Promise<Plain|null>{
  const v=envelope(raw,now);if(!v)return null;
  try{
    const nonce=unb64(v.nonce);if(nonce.length!==12)return null;
    const bytes=await webCrypto.subtle.decrypt({name:'AES-GCM',iv:nonce,additionalData:aad(v.savedAt)},
      await key(token,webCrypto),unb64(v.ciphertext));
    const data=JSON.parse(dec.decode(bytes)),p=data?.payload;
    if(data?.savedAt!==v.savedAt||!data?.scope||!validScope(data.scope)||!p)return null;
    const payload=makeOdometerSubmission(p.requestKey,p.observedAt,String(p.value),p.unit,p.photo);
    if(!payload||payload.value!==p.value)return null;
    return {scope:{actorId:data.scope.actorId,ownerId:data.scope.ownerId,vehicleId:data.scope.vehicleId},payload,savedAt:v.savedAt};
  }catch{return null;}
}
export class OdometerDraftStore{
  constructor(private readonly storage:StorageLike,private readonly currentToken:()=>string|null,
    private readonly webCrypto:Crypto=globalThis.crypto,private readonly clock:()=>number=Date.now){}
  private guard(token:string){if(!token||token!==this.currentToken())throw Error('Сессия изменилась');}
  async read(scope:DraftScope){
    const token=this.currentToken();if(!token||!validScope(scope))return null;
    const raw=this.storage.getItem(ODOMETER_DRAFT_KEY);if(!raw)return null;
    const now=this.clock(),parsed=envelope(raw,now);
    if(!parsed){
      if(this.currentToken()===token&&this.storage.getItem(ODOMETER_DRAFT_KEY)===raw)this.storage.removeItem(ODOMETER_DRAFT_KEY);
      return null;
    }
    const p=await unpack(raw,token,now,this.webCrypto);
    if(this.currentToken()!==token||this.storage.getItem(ODOMETER_DRAFT_KEY)!==raw||!p||!sameScope(p.scope,scope))return null;
    return {payload:p.payload,savedAt:p.savedAt};
  }
  async save(scope:DraftScope,payload:OdometerSubmission){
    const token=this.currentToken();if(!token||!validScope(scope))throw Error('Нет действующей сессии');
    const valid=makeOdometerSubmission(payload.requestKey,payload.observedAt,String(payload.value),payload.unit,payload.photo);
    if(!valid||valid.value!==payload.value)throw Error('Некорректный черновик');
    const now=this.clock(),prior=this.storage.getItem(ODOMETER_DRAFT_KEY);
    if(prior&&envelope(prior,now)){
      const old=await unpack(prior,token,now,this.webCrypto);
      this.guard(token);
      if(!old||!sameScope(old.scope,scope)||!samePayload(old.payload,valid))
        throw Error('Уже есть сохранённая отправка. Сначала завершите её или удалите вручную.');
      if(this.storage.getItem(ODOMETER_DRAFT_KEY)!==prior)throw Error('Черновик изменился в другой вкладке');
      return {savedAt:old.savedAt};
    }
    const nonce=this.webCrypto.getRandomValues(new Uint8Array(12));
    const plain:Plain={scope:{...scope},payload:valid,savedAt:now};
    const cipher=await this.webCrypto.subtle.encrypt({name:'AES-GCM',iv:nonce,additionalData:aad(now)},
      await key(token,this.webCrypto),enc.encode(JSON.stringify(plain)));
    this.guard(token);
    if(this.storage.getItem(ODOMETER_DRAFT_KEY)!==prior)throw Error('Черновик изменился в другой вкладке');
    const value=JSON.stringify({version:1,savedAt:now,nonce:b64(nonce),ciphertext:b64(new Uint8Array(cipher))});
    if(value.length>maxCipher+300)throw Error('Фото слишком большое для локального сохранения');
    this.storage.setItem(ODOMETER_DRAFT_KEY,value);
    return {savedAt:now};
  }
  async remove(scope:DraftScope,requestKey:string){
    const token=this.currentToken();if(!token||!validScope(scope)||!odometerUuid(requestKey))return false;
    const raw=this.storage.getItem(ODOMETER_DRAFT_KEY);if(!raw)return false;
    const p=await unpack(raw,token,this.clock(),this.webCrypto);
    if(this.currentToken()!==token||!p||!sameScope(p.scope,scope)||p.payload.requestKey!==requestKey||
      this.storage.getItem(ODOMETER_DRAFT_KEY)!==raw)return false;
    this.storage.removeItem(ODOMETER_DRAFT_KEY);return true;
  }
}
