import { useEffect,useRef,useState } from 'react';
import { get,getToken,post } from '../api.ts';

type Stage='idle'|'confirm'|'sending'|'unknown'|'reading'|'cancelled'|'review'|'retry';
export function ShopCancellationControl({orderId,capability,reload}:{
 orderId:string;capability:unknown;reload:()=>void;
}){
 const [stage,setStage]=useState<Stage>('idle');
 const current=useRef(false),locked=useRef(false);
 useEffect(()=>{current.current=true;return()=>{current.current=false;}},[]);
 const path='/api/shop/orders/'+encodeURIComponent(orderId);
 async function run(mutate:boolean){
  if(locked.current||!orderId||mutate&&capability!=='cancel')return;
  const token=getToken();
  if(!token)return;
  const active=()=>current.current&&getToken()===token;
  locked.current=true;
  setStage(mutate?'sending':'reading');
  const same=(o:any)=>o?.id===orderId&&typeof o.status==='string';
  try{
   if(mutate){
    try{const o=await post(path+'/cancel');if(same(o)&&o.status==='cancelled'){if(active()){setStage('cancelled');reload();}return;}}
    catch{ /* Outcome may already be committed; use a read, not another write. */ }
   }
   if(!active())return;
   const o=await get(path);
   if(!active())return;
   if(!same(o)){setStage('unknown');return;}
   if(o.status==='cancelled'){setStage('cancelled');reload();return;}
   // Never automatically resubmit. An authoritative still-cancellable result
   // allows the buyer to choose a fresh request and see the confirmation again.
   setStage(o.cancelAction==='cancel'?'retry':'review');
   if(o.cancelAction!=='cancel')reload();
  }catch{if(active())setStage('unknown');}
  finally{locked.current=false;}
 }
 if(stage==='cancelled')return <p role="status">Заказ отменён. Если была оплата, возврат подтверждается отдельно.</p>;
 if(stage==='unknown'||stage==='reading')return <div className="stack">
  <p role="status">{stage==='reading'?'Проверяем состояние заказа…':'Не удалось подтвердить отмену. Сначала проверьте состояние заказа, не отправляйте запрос повторно.'}</p>
  <button type="button" className="btn ghost small" disabled={stage==='reading'} onClick={()=>void run(false)}>Проверить состояние заказа</button>
 </div>;
 if(stage==='sending')return <p role="status">Отправляем отмену…</p>;
 if(stage==='review'||capability==='support')return <div className="stack">
  <p className="note">{stage==='review'?'Отмена не подтверждена. Состояние заказа изменилось.':'Самостоятельная отмена заказа сейчас недоступна.'} Если не хотите ждать или товар не забрали, запросите отмену через поддержку.</p>
  <a className="btn ghost small" href="#/support">Открыть поддержку</a>
 </div>;
 if(capability!=='cancel')return null;
 if(stage==='confirm')return <div className="stack">
  <p>Отменить весь заказ? Если была оплата, возврат проверяется отдельно.</p>
  <div className="row"><button type="button" className="btn ghost small" onClick={()=>void run(true)}>Подтвердить отмену</button>
  <button type="button" className="btn ghost small" onClick={()=>setStage('idle')}>Оставить заказ</button></div>
 </div>;
 return <div className="stack">
  {stage==='retry'&&<p role="status">Заказ не отменён. Можно повторить запрос.</p>}
  <button type="button" className="btn ghost small" onClick={()=>setStage('confirm')}>Отменить заказ</button>
 </div>;
}
