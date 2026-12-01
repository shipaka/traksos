import type {Db} from '../db/index.ts';
import {bad,conflict,forbidden,type Ctx,type Router} from './router.ts';
import {ShopReceivingStore,receivingAppendInput,receivingDigest,type ReceivingAuthority,type ReceivingEvidence,type ReceivingEvidenceChoices,type SupplierReturnAuthority} from '../services/shopReceivingStore.ts';

export const SHOP_RECEIVING_READ='/api/shop/receiving/read';
export const SHOP_RECEIVING_APPEND='/api/shop/receiving/append';
export const SHOP_RECEIVING_EDITOR_OPTIONS='/api/shop/receiving/editor-options';
export function registerShopReceivingRoutes(router:Router,db:Db,options:{
  enabled?:boolean;available:()=>Promise<boolean>;authority?:ReceivingAuthority;evidence?:ReceivingEvidence;choices?:ReceivingEvidenceChoices;supplierReturn?:SupplierReturnAuthority;
}){
  if(options.enabled!==true||db.driver!=='pg'||typeof options.authority!=='function'||typeof options.evidence!=='function')return false;
  const store=new ShopReceivingStore(db,options.authority,options.evidence,options.supplierReturn);
  const guard=async(c:Ctx)=>{
    if(c.query.toString()!=='')throw bad('validation','Передайте параметры в теле запроса');
    if(!await options.available())throw forbidden('Сверка приёмки недоступна');
  };
  router.post(SHOP_RECEIVING_READ,true,async(c:Ctx)=>{
    await guard(c);
    const result=await store.read(c.user,c.headers.authorization,c.body);
    // Fresh exact-session, scope and snapshot fence after the first transaction.
    const current=await store.read(c.user,c.headers.authorization,{orderId:result.orderId});
    if(receivingDigest(current)!==receivingDigest(result))throw conflict('receiving_changed','История или полномочия изменились. Обновите заказ.');
    if(!await options.available())throw forbidden();
    return current;
  });
  const choices=options.choices;
  if(choices)router.post(SHOP_RECEIVING_EDITOR_OPTIONS,true,async(c:Ctx)=>{
    await guard(c);
    const result=await store.editorOptions(c.user,c.headers.authorization,c.body,choices);
    const current=await store.editorOptions(c.user,c.headers.authorization,c.body,choices);
    if(receivingDigest(current)!==receivingDigest(result))throw conflict('receiving_changed','Вложения или полномочия изменились');
    if(!await options.available())throw forbidden();
    return current;
  });
  router.post(SHOP_RECEIVING_APPEND,true,async(c:Ctx)=>{
    await guard(c);
    const parsed=receivingAppendInput.safeParse(c.body);
    if(!parsed.success)throw bad('validation','Проверьте данные приёмки');
    const result=await store.append(c.user,c.headers.authorization,parsed.data);
    // Mutation has committed. If read access is revoked or history changed
    // meanwhile, withhold details; never retry internally or roll back a
    // committed observation. Client must refresh or replay the same request.
    const current=await store.read(c.user,c.headers.authorization,{orderId:result.orderId});
    const {appliedVersion,...snapshot}=result;
    if(receivingDigest(current)!==receivingDigest(snapshot))throw conflict('receiving_changed','Запись могла сохраниться. Обновите историю.');
    if(!await options.available())throw forbidden('Запись могла сохраниться. Обновите историю после восстановления доступа.');
    return {appliedVersion,...current};
  });
  return true;
}
