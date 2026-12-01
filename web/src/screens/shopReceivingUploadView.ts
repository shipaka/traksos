import type {EditorScope,EvidenceChoice} from './shopReceivingEditorView.ts';
type Obj=Record<string,unknown>;
const obj=(x:unknown):x is Obj=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Obj,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
export const RECEIVING_IMAGE_MAX=600_000;
export type AttachmentKind='photo'|'document';
export type UploadCommand=EditorScope&{requestId:string;kind:AttachmentKind;mime:'image/jpeg';dataBase64:string};
export function validPreparedJpeg(value:string):string|null{
  const prefix='data:image/jpeg;base64,';
  if(!value.startsWith(prefix)||value.length>prefix.length+800_000)return null;
  const b64=value.slice(prefix.length);
  if(!b64.length||b64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))return null;
  const pad=b64.endsWith('==')?2:b64.endsWith('=')?1:0;
  const size=b64.length/4*3-pad;
  // Canonical base64 padding and JPEG SOI. This is a client-side check
  // only; the server must perform full independent safe image decoding.
  if(size<1000||size>RECEIVING_IMAGE_MAX||!b64.startsWith('/9j/'))return null;
  const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  if(pad&&((alphabet.indexOf(b64[b64.length-pad-1])&(pad===2?15:3))!==0))return null;
  return b64;
}
export function buildUpload(scope:EditorScope,requestId:string,kind:AttachmentKind,dataUrl:string):UploadCommand|null{
  const dataBase64=validPreparedJpeg(dataUrl);
  if(!dataBase64||!uuid(requestId)||(kind!=='photo'&&kind!=='document')||scope.version>=200)return null;
  return {...scope,requestId,kind,mime:'image/jpeg',dataBase64};
}
export function readUploadAck(raw:unknown,cmd:UploadCommand){
  if(!obj(raw)||!exact(raw,['orderId','legalScope','authorityRevision','version','requestId','referenceId','kind','duplicate'])||
    raw.orderId!==cmd.orderId||raw.legalScope!==cmd.legalScope||raw.authorityRevision!==cmd.authorityRevision||
    raw.version!==cmd.version||raw.requestId!==cmd.requestId||raw.kind!==cmd.kind||
    !uuid(raw.referenceId)||typeof raw.duplicate!=='boolean')return null;
  return {referenceId:raw.referenceId,kind:cmd.kind,duplicate:raw.duplicate};
}
export function confirmUploadChoice(choices:EvidenceChoice[],ack:{referenceId:string;kind:AttachmentKind}){
  return choices.some(c=>c.referenceId===ack.referenceId&&c.kind===ack.kind);
}
