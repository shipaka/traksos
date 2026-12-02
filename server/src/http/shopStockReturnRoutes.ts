import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,forbidden,HttpError,type AuthUser,type Ctx,type Router} from './router.ts';
import {sha256} from '../util.ts';
import {receivingDigest} from '../services/shopReceivingStore.ts';
import {stockReturnPairInput,type ShopStockReturnComposition} from '../services/shopStockReturnComposition.ts';
import type {ShopStockReturnReceipt} from '../services/shopStockReturnReceipt.ts';

export const SHOP_STOCK_RETURN_APPEND='/api/shop/stock-return/append';
export const SHOP_STOCK_RETURN_RECEIPT='/api/shop/stock-return/receipt';
type Input=z.infer<typeof stockReturnPairInput>;
type Operation='append'|'receipt';
const id=z.string().uuid().refine(v=>v===v.toLowerCase());
const digest=z.string().regex(/^[0-9a-f]{64}$/);
const revision=z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const grantSchema=z.object({actorId:id,sessionDigest:digest,requestDigest:digest,operation:z.enum(['append','receipt']),
  generation:revision,permitted:z.literal(true)}).strict();
type Grant=z.infer<typeof grantSchema>;
type Scope=Readonly<Omit<Grant,'generation'|'permitted'>>;
const fields={orderId:id,receivingEventId:id,receivingVersion:z.number().int().min(1).max(200),
  stockEventId:id,stockVersion:z.number().int().min(2).max(10000)};
const applied=z.object(fields).strict();
const confirmed=z.object({status:z.literal('confirmed'),...fields}).strict();
type Result=z.infer<typeof confirmed>|{status:'unresolved'};
const unresolved=():Result=>({status:'unresolved'});
const maxBodyBytes=64*1024;

// Trusted host must resolve the exact live session, current operation-specific
// organization/order/SKU permission, immutable authority generation and deploy
// readiness. No grant based solely on roles or client-supplied scope.
// admit must durably charge per-actor and global quotas before returning true;
// recheck is read-only and never grants another dispatch.
export interface ShopStockReturnHttpGate{
  admit(actor:AuthUser,authorization:string,input:Readonly<Input>,scope:Scope):Promise<unknown>;
  recheck(actor:AuthUser,authorization:string,input:Readonly<Input>,scope:Scope):Promise<unknown>;
}
function exactGrant(value:unknown,expected:Scope):Grant|null{
  const p=grantSchema.safeParse(value);
  return p.success&&Object.entries(expected).every(([k,v])=>p.data[k as keyof Scope]===v)?p.data:null;
}
function exactReceipt(value:unknown,input:Input){
  const p=applied.safeParse(value);
  if(!p.success)return null;
  const r=p.data;
  return r.orderId===input.receiving.orderId&&r.receivingEventId===input.receiving.requestId&&
    r.receivingVersion===input.receiving.expectedVersion+1&&r.stockEventId===input.stock.eventId&&
    r.stockVersion===input.stock.expectedVersion+1?r:null;
}
function decodeConfirmation(value:unknown,input:Input):Result{
  const p=confirmed.safeParse(value);
  if(!p.success)return unresolved();
  const {status,...receipt}=p.data;
  const exact=exactReceipt(receipt,input);
  return exact?{status,...exact}:unresolved();
}
function parseContext(c:Ctx,operation:Operation){
  const actor=c.user,authorization=c.headers.authorization;
  if(!actor||actor.status!=='active'||!id.safeParse(actor.id).success||
    typeof authorization!=='string'||!/^Bearer [^\s,]{1,512}$/.test(authorization))throw forbidden();
  if(c.query.toString()!==''||Object.keys(c.params).length!==0)throw bad('validation','Передайте параметры в теле запроса');
  const contentType=c.headers['content-type'];
  if(typeof contentType!=='string'||!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(contentType))
    throw new HttpError(415,'unsupported_media_type','Ожидается JSON');
  if(typeof c.rawBody!=='string'||Buffer.byteLength(c.rawBody,'utf8')>maxBodyBytes)
    throw new HttpError(413,'too_large','Запрос слишком большой');
  const p=stockReturnPairInput.safeParse(c.body);
  if(!p.success||p.data.receiving.observation.kind!=='return'||
    p.data.receiving.observation.quantity!==p.data.stock.action.quantity)throw bad('validation','Проверьте данные возврата');
  const input=p.data;
  const scope:Scope=Object.freeze({actorId:actor.id,sessionDigest:sha256(authorization.slice(7)),
    requestDigest:receivingDigest(input),operation});
  return {actor,authorization,input,scope};
}

export function registerShopStockReturnRoutes(router:Router,db:Db,options:{
  enabled?:boolean;composition?:Pick<ShopStockReturnComposition,'append'>;
  receipt?:Pick<ShopStockReturnReceipt,'inspect'>;gate?:ShopStockReturnHttpGate;
}){
  const composition=options.composition,receipt=options.receipt,gate=options.gate;
  if(options.enabled!==true||db.driver!=='pg'||typeof composition?.append!=='function'||
    typeof receipt?.inspect!=='function'||typeof gate?.admit!=='function'||typeof gate?.recheck!=='function')return false;

  async function handle(c:Ctx,operation:Operation):Promise<Result>{
    const {actor,authorization,input,scope}=parseContext(c,operation);
    let initial:Grant|null=null;
    try{initial=exactGrant(await gate!.admit(actor,authorization,input,scope),scope);}
    catch{throw new HttpError(503,'return_unavailable','Возврат временно недоступен');}
    if(!initial)throw forbidden('Возврат недоступен');
    const generation=initial.generation;
    const fresh=async()=>exactGrant(await gate!.recheck(actor,authorization,input,scope),scope)?.generation===generation;
    // Do not leak data if a gate, write, receipt, or final verification fails.
    // Once append has been invoked, even a thrown error is an unknown outcome.
    // Never call append twice, including after a lost response.
    try{
      if(!await fresh())return unresolved();
      if(operation==='append'){
        const result=await composition!.append(actor,authorization,input);
        if(!exactReceipt(result,input))return unresolved();
        if(!await fresh())return unresolved();
      }
      const result=decodeConfirmation(await receipt!.inspect(actor,authorization,input),input);
      if(result.status!=='confirmed'||!await fresh())return unresolved();
      return result;
    }catch{return unresolved();}
  }
  router.post(SHOP_STOCK_RETURN_APPEND,true,(c:Ctx)=>handle(c,'append'));
  router.post(SHOP_STOCK_RETURN_RECEIPT,true,(c:Ctx)=>handle(c,'receipt'));
  return true;
}
