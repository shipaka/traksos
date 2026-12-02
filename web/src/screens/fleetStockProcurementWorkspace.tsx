import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {decodeStock,decodeStockHistory,decodePurchase,formatKopecks,movementLabels,purchaseLabels,type StockScope,type PurchaseScope} from './fleetStockProcurementView.ts';
type Gate={enabled:boolean;sessionKey:string;isCurrent:()=>boolean};
type StockProps=Gate&{scope:StockScope;label:string;load:(s:StockScope)=>Promise<unknown>;history:(s:StockScope,before:number)=>Promise<unknown>};
type PurchaseProps=Gate&{scope:PurchaseScope;label:string;skuLabel:(id:string)=>string;load:(s:PurchaseScope)=>Promise<unknown>};
const identity=(p:StockProps|PurchaseProps)=>JSON.stringify([p.sessionKey,p.scope]);
function usePrivateSession<P extends StockProps|PurchaseProps>(p:P){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),revoked=useRef(false);
  const [hidden,setHidden]=useState(false),[busy,setBusy]=useState(false),[failed,setFailed]=useState(false);
  const lock=useRef(false);
  const current=()=>alive.current&&!revoked.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&identity(latest.current)===initial.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{revoked.current=true;setHidden(true);};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const run=async(task:()=>Promise<void>)=>{
    if(!current()||lock.current)return;
    lock.current=true;setBusy(true);setFailed(false);
    try{await task();}catch{if(current())setFailed(true);}
    finally{lock.current=false;if(current())setBusy(false);}
  };
  return {current,run,latest,busy,failed,visible:!hidden&&!revoked.current&&token.current===getToken()&&p.isCurrent()};
}
export function FleetStockCard(p:StockProps){
  if(!p.enabled||!p.isCurrent()||!getToken())return null;
  return <StockSession key={identity(p)} {...p}/>;
}
function StockSession(p:StockProps){
  const g=usePrivateSession(p),[stock,setStock]=useState<ReturnType<typeof decodeStock>>(null),[page,setPage]=useState<ReturnType<typeof decodeStockHistory>>(null);
  const load=()=>g.run(async()=>{
    setStock(null);setPage(null);
    const raw=await g.latest.current.load({...p.scope});if(!g.current())return;
    const next=decodeStock(raw,p.scope);if(!next)throw Error('invalid_stock');setStock(next);
  });
  const history=(before:number)=>g.run(async()=>{
    if(!stock)return;setPage(null);
    const raw=await g.latest.current.history({...p.scope},before);if(!g.current())return;
    const next=decodeStockHistory(raw,p.scope,before,stock.version);if(!next){setStock(null);throw Error('stock_changed');}setPage(next);
  });
  if(!g.visible)return null;
  return <section className="card stack" aria-label="Собственный склад">
    <b>Собственный склад · {p.label}</b><span className="note">Остатки организации, не поставщика. Единица — штука.</span>
    <button className="btn ghost small" type="button" disabled={g.busy} onClick={()=>void load()}>{stock?'Обновить остатки':'Показать остатки'}</button>
    {g.busy&&<span role="status">Загрузка…</span>}{g.failed&&<span role="alert">Данные не подтверждены. Обновите остатки и проверьте доступ.</span>}
    {stock&&(stock.initialized?<div className="stack"><b>Доступно: {stock.available} шт.</b>
      <span>Пригодный остаток: {stock.onHand} · Резерв: {stock.reserved} · Карантин: {stock.quarantine}</span></div>:
      <span className="note">Остатки неизвестны до первичной инвентаризации.</span>)}
    {stock&&<button className="btn ghost small" type="button" disabled={g.busy} onClick={()=>void history(10001)}>История движений</button>}
    {page&&<><ol>{page.items.map(m=><li key={m.sequence}>{new Date(m.atMs).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} · {movementLabels[m.kind]}{m.kind==='counted'?'':' · '+m.quantity+' шт.'} · {m.reason}</li>)}</ol>
      {!page.items.length&&<p>Движений нет.</p>}
      {page.nextBefore!==null&&<button className="btn ghost small" type="button" disabled={g.busy} onClick={()=>void history(page.nextBefore!)}>Более ранние движения</button>}</>}
  </section>;
}
export function FleetProcurementCard(p:PurchaseProps){
  if(!p.enabled||!p.isCurrent()||!getToken())return null;
  return <PurchaseSession key={identity(p)} {...p}/>;
}
function PurchaseSession(p:PurchaseProps){
  const g=usePrivateSession(p),[purchase,setPurchase]=useState<ReturnType<typeof decodePurchase>>(null);
  const load=()=>g.run(async()=>{
    setPurchase(null);const raw=await g.latest.current.load({...p.scope});if(!g.current())return;
    const next=decodePurchase(raw,p.scope);if(!next)throw Error('invalid_purchase');setPurchase(next);
  });
  if(!g.visible)return null;
  return <section className="card stack" aria-label="Внутренняя закупка">
    <b>Внутренняя закупка · {p.label}</b>
    <span className="note">Не является заказом поставщику или подтверждением оплаты.</span>
    <button className="btn ghost small" type="button" disabled={g.busy} onClick={()=>void load()}>{purchase?'Обновить заявку':'Показать заявку'}</button>
    {g.busy&&<span role="status">Загрузка…</span>}{g.failed&&<span role="alert">Не удалось проверить заявку.</span>}
    {purchase&&<><b>{purchaseLabels[purchase.state]}</b><span>Плановая сумма: {formatKopecks(purchase.totalKopecks)}</span>
      {purchase.approvedLimitKopecks!==null&&<span>Лимит при согласовании: {formatKopecks(purchase.approvedLimitKopecks)}</span>}
      {purchase.lines.map(l=><article className="stack" key={l.lineId}><b>{p.skuLabel(l.skuId)||'Деталь'}</b>
        <span>{l.quantity} шт. × {formatKopecks(l.unitPriceKopecks)}</span><span>Поступило: {l.receivedQuantity} · Осталось: {l.remainingQuantity}</span></article>)}
      {purchase.shortageReason&&<p>Причина недопоставки: {purchase.shortageReason}</p>}</>}
  </section>;
}
