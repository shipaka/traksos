import {validPartsId,type PartsView} from './customerSuppliedPartsView.ts';

export const PHOTO_MAX_SOURCE=8_000_000;
export const PHOTO_MAX_JPEG=700_000;
export type PartsPhotoCommand={scopeEpoch:string;requestId:string;jpegBase64:string};
export type PartsPhotoAttempt={partId:string;expectedRevision:number;command:PartsPhotoCommand};
type PhotoRow={id:string;photoIds:readonly string[]};
export function photoUploadPath(orderId:string){
  if(!validPartsId(orderId))throw Error('Некорректная заявка');
  return '/api/orders/'+orderId+'/customer-parts/photos';
}
export function photoReadPath(orderId:string,view:PartsView,photoId:string){
  if(!validPartsId(view.scopeEpoch)||!validPartsId(photoId)||!view.items.some(p=>p.photoIds.includes(photoId)))throw Error('Фото не прикреплено');
  return photoUploadPath(orderId)+'/'+view.scopeEpoch+'/'+photoId;
}
export function jpegPayload(dataUrl:string){
  const prefix='data:image/jpeg;base64,';
  if(typeof dataUrl!=='string'||!dataUrl.startsWith(prefix)||dataUrl.length>prefix.length+Math.ceil(PHOTO_MAX_JPEG/3)*4)throw Error('Некорректное фото');
  const b64=dataUrl.slice(prefix.length);
  if(b64.length%4!==0||!/^[A-Za-z0-9+/]+={0,2}$/.test(b64))throw Error('Некорректное фото');
  const bytes=b64.length/4*3-(b64.endsWith('==')?2:b64.endsWith('=')?1:0);
  if(bytes<1000||bytes>PHOTO_MAX_JPEG||!b64.startsWith('/9j/'))throw Error('Некорректный размер или формат фото');
  return b64;
}
export function canAttachPhoto(view:PartsView,rows:readonly PhotoRow[],partId:string){
  const matches=rows.filter(r=>r.id===partId);
  return view.canReplace&&view.revision<500&&validPartsId(view.scopeEpoch)&&validPartsId(partId)&&matches.length===1&&matches[0].photoIds.length<5;
}
export function buildPhotoAttempt(view:PartsView,rows:readonly PhotoRow[],partId:string,requestId:string,dataUrl:string):PartsPhotoAttempt{
  if(!canAttachPhoto(view,rows,partId)||!validPartsId(requestId))throw Error('Фото недоступно для этой позиции');
  return {partId,expectedRevision:view.revision,command:{scopeEpoch:view.scopeEpoch,requestId,jpegBase64:jpegPayload(dataUrl)}};
}
export function currentPhotoAttempt(attempt:PartsPhotoAttempt,view:PartsView,rows:readonly PhotoRow[]){
  return attempt.command.scopeEpoch===view.scopeEpoch&&attempt.expectedRevision===view.revision&&canAttachPhoto(view,rows,attempt.partId);
}
export function decodePhotoReceipt(raw:unknown):{id:string;duplicate:boolean}|null{
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
  const r=raw as Record<string,unknown>;
  return Object.keys(r).length===2&&Object.prototype.hasOwnProperty.call(r,'id')&&Object.prototype.hasOwnProperty.call(r,'duplicate')&&
    validPartsId(r.id)&&typeof r.duplicate==='boolean'?{id:r.id,duplicate:r.duplicate}:null;
}
export function attachPhotoReceipt<T extends PhotoRow>(rows:readonly T[],partId:string,photoId:string):T[] {
  if(!validPartsId(partId)||!validPartsId(photoId)||rows.filter(r=>r.id===partId).length!==1)throw Error('Позиция не найдена');
  return rows.map(r=>{
    if(r.id!==partId||r.photoIds.includes(photoId))return r;
    if(r.photoIds.length>=5)throw Error('Достигнут лимит фото');
    return {...r,photoIds:[...r.photoIds,photoId]};
  });
}
