import {bad,forbidden,Raw,type Ctx,type Router} from './router.ts';
import type {ShopReceivingAttachments} from '../services/shopReceivingAttachments.ts';

export const RECEIVING_ATTACHMENT_UPLOAD='/api/shop/receiving/attachments/upload';
export const RECEIVING_ATTACHMENT_FILE='/api/shop/receiving/attachments/file';
export function registerShopReceivingAttachmentRoutes(r:Router,options:{
  enabled?:boolean;available:()=>Promise<boolean>;attachments?:ShopReceivingAttachments;
}){
  const a=options.attachments;
  if(options.enabled!==true||!a)return false;
  const guard=async(c:Ctx)=>{
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры в теле запроса');
    if(!await options.available())throw forbidden();
  };
  r.post(RECEIVING_ATTACHMENT_UPLOAD,true,async(c:Ctx)=>{
    await guard(c);
    // App transport must authenticate before bounded body parsing.
    const result=await a.upload(c.user,c.headers.authorization,c.body);
    if(!await options.available())throw forbidden('Загрузка могла сохраниться. Обновите список вложений.');
    return result;
  });
  r.post(RECEIVING_ATTACHMENT_FILE,true,async(c:Ctx)=>{
    await guard(c);
    const f=await a.file(c.user,c.headers.authorization,c.body);
    if(!await options.available())throw forbidden();
    return new Raw(f.mime,f.body,{'content-disposition':'attachment; filename="receiving-image"','content-security-policy':"default-src 'none'; sandbox"});
  });
  return true;
}
