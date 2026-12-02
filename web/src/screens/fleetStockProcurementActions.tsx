import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {decodeStock,decodePurchase,movementLabels,type StockScope,type PurchaseScope} from './fleetStockProcurementView.ts';
import {stockActions,purchaseActions,buildStockCommand,buildPurchaseCommand,verifyStockAck,verifyPurchaseAck,
  type StockKind,type PurchaseKind,type StockDraft,type PurchaseDraft,type StockChoices,type ReceiptChoice,type Command} from './fleetStockProcurementCommands.ts';
type Gate={enabled:boolean;sessionKey:string;isCurrent:()=>boolean;onSaved:()=>void};
type Stock=NonNullable<ReturnType<typeof decodeStock>>;
type Purchase=NonNullable<ReturnType<typeof decodePurchase>>;
type StockProps=Gate&{scope:StockScope;stock:Stock;allowed:readonly StockKind[];choices:StockChoices;submit:(s:StockScope,c:Command)=>Promise<unknown>};
type PurchaseProps=Gate&{scope:PurchaseScope;purchase:Purchase;allowed:readonly PurchaseKind[];receipts:readonly ReceiptChoice[];submit:(s:PurchaseScope,c:Command)=>Promise<unknown>};
const identity=(p:StockProps|PurchaseProps)=>JSON.stringify([p.sessionKey,p.scope,'stock' in p?p.stock.version:p.purchase.version]);
const purchaseActionsLabels:Record<PurchaseKind,string>={submitted:'Отправить на согласование',approved:'Согласовать',rejected:'Отклонить',cancelled:'Отменить заявку',receipt_linked:'Связать складское поступление',closed_short:'Закрыть с недопоставкой'};
function useCommandSession<P extends StockProps|PurchaseProps>(p:P){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),revoked=useRef(false),lock=useRef(false);
  const pending=useRef<Command|null>(null);
  const [hidden,setHidden]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[invalid,setInvalid]=useState(false),[saved,setSaved]=useState(false);
  const current=()=>alive.current&&!revoked.current&&!!token.current&&token.current===getToken()&&latest.current.enabled&&latest.current.isCurrent()&&identity(latest.current)===initial.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{revoked.current=true;pending.current=null;setHidden(true);};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;pending.current=null;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const send=async(build:(p:P,eventId:string,operationId:string)=>Command|null,allowed:(p:P,c:Command)=>boolean,submit:(p:P,c:Command)=>Promise<unknown>,verify:(p:P,raw:unknown,c:Command)=>boolean)=>{
    if(!current()||lock.current||saved)return;
    const props=latest.current;
    let c=pending.current;
    if(!c){
      if(typeof crypto.randomUUID!=='function'){setInvalid(true);return;}
      c=build(props,crypto.randomUUID(),crypto.randomUUID());if(!c){setInvalid(true);return;}
      pending.current=c;
    }
    if(!allowed(props,c))return;
    lock.current=true;setBusy(true);setInvalid(false);setUncertain(false);
    try{
      const raw=await submit(props,c);if(!current())return;
      if(!verify(props,raw,c))throw Error('unverified_ack');
      pending.current=null;setSaved(true);latest.current.onSaved();
    }catch{if(current())setUncertain(true);}
    finally{lock.current=false;if(current())setBusy(false);}
  };
  return {send,busy,uncertain,invalid,saved,frozen:busy||uncertain||saved,
    visible:!hidden&&!revoked.current&&token.current===getToken()&&p.isCurrent()};
}
function Feedback({busy,uncertain,invalid,saved}:{busy:boolean;uncertain:boolean;invalid:boolean;saved:boolean}){
  return <>{invalid&&<span role="alert">Проверьте количество, основание и разрешённые варианты.</span>}
    {uncertain&&<span role="alert">Результат не подтверждён. Повторите эту же команду; при конфликте версии обновите данные и сверяйте историю.</span>}
    {saved&&<span role="status">Изменение подтверждено сервером.</span>}{busy&&<span role="status">Сохранение…</span>}</>;
}
const newStock=(kind:StockKind):StockDraft=>({kind,ref:'',quantity:'',reason:'',source:'',condition:'',counted:'',quarantine:''});
export function FleetStockActions(p:StockProps){
  if(!p.enabled||!p.isCurrent()||!getToken()||!stockActions(p.stock,p.allowed).length)return null;
  return <StockForm key={identity(p)} {...p}/>;
}
function StockForm(p:StockProps){
  const g=useCommandSession(p),[draft,setDraft]=useState(()=>newStock(stockActions(p.stock,p.allowed)[0]));
  const options=stockActions(p.stock,p.allowed);
  const choices=draft.kind==='received'?p.choices.receipts:draft.kind==='reserved'?p.choices.demands:
    draft.kind==='issued'||draft.kind==='released'?p.choices.reservations:draft.kind==='returned'?p.choices.issues:
    draft.kind==='counted'?p.choices.counts:null;
  const patch=(v:Partial<StockDraft>)=>{if(!g.frozen)setDraft(d=>({...d,...v}));};
  if(!g.visible)return null;
  if(g.saved)return <Feedback {...g}/>;
  return <form className="card stack" onSubmit={e=>{e.preventDefault();void g.send(
    (p,id,op)=>buildStockCommand(p.stock,p.allowed,draft,p.choices,id,op),
    (p,c)=>stockActions(p.stock,p.allowed).includes(c.action.kind as StockKind),
    (p,c)=>p.submit(p.scope,c),(p,r,c)=>verifyStockAck(r,p.scope,c));}}>
    <b>Складская операция</b>
    <label className="stack">Действие<select disabled={g.frozen} value={draft.kind} onChange={e=>setDraft(newStock(e.target.value as StockKind))}>
      {options.map(k=><option key={k} value={k}>{movementLabels[k]}</option>)}</select></label>
    {choices&&<label className="stack">Связанный документ / запись<select disabled={g.frozen} value={draft.ref} onChange={e=>patch({ref:e.target.value})}>
      <option value="">Выберите</option>{choices.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select>
      {!choices.length&&<span className="note">Нет доступных записей.</span>}</label>}
    {draft.kind==='counted'?<>
      <label className="stack">Фактически пригодных, шт.<input disabled={g.frozen} inputMode="numeric" value={draft.counted} onChange={e=>patch({counted:e.target.value})}/></label>
      <label className="stack">Фактически в карантине, шт.<input disabled={g.frozen} inputMode="numeric" value={draft.quarantine} onChange={e=>patch({quarantine:e.target.value})}/></label>
    </>:<label className="stack">Количество, шт.<input disabled={g.frozen} inputMode="numeric" value={draft.quantity} onChange={e=>patch({quantity:e.target.value})}/></label>}
    {draft.kind==='returned'&&<label className="stack">Состояние<select disabled={g.frozen} value={draft.condition} onChange={e=>patch({condition:e.target.value})}>
      <option value="">Выберите</option><option value="serviceable">Пригодная</option><option value="quarantine">Карантин</option></select></label>}
    {draft.kind==='written_off'&&<label className="stack">Источник списания<select disabled={g.frozen} value={draft.source} onChange={e=>patch({source:e.target.value})}>
      <option value="">Выберите</option><option value="available">Свободный остаток</option><option value="quarantine">Карантин</option></select></label>}
    <label className="stack">Основание<textarea disabled={g.frozen} maxLength={2000} value={draft.reason} onChange={e=>patch({reason:e.target.value})}/></label>
    <Feedback {...g}/><button type="submit" className="btn" disabled={g.busy||!options.includes(draft.kind)}>{g.uncertain?'Повторить отправку':'Сохранить движение'}</button>
  </form>;
}
export function FleetProcurementActions(p:PurchaseProps){
  if(!p.enabled||!p.isCurrent()||!getToken()||!purchaseActions(p.purchase,p.allowed).length)return null;
  return <PurchaseForm key={identity(p)} {...p}/>;
}
function PurchaseForm(p:PurchaseProps){
  const g=useCommandSession(p),[draft,setDraft]=useState<PurchaseDraft>(()=>({kind:purchaseActions(p.purchase,p.allowed)[0],reason:'',ref:''}));
  const options=purchaseActions(p.purchase,p.allowed);
  if(!g.visible)return null;if(g.saved)return <Feedback {...g}/>;
  return <form className="card stack" onSubmit={e=>{e.preventDefault();void g.send(
    (p,id)=>buildPurchaseCommand(p.purchase,p.allowed,draft,p.receipts,id),
    (p,c)=>purchaseActions(p.purchase,p.allowed).includes(c.action.kind as PurchaseKind),
    (p,c)=>p.submit(p.scope,c),(p,r,c)=>verifyPurchaseAck(r,p.scope,c));}}>
    <b>Действие по закупке</b>
    <label className="stack">Действие<select disabled={g.frozen} value={draft.kind} onChange={e=>setDraft({kind:e.target.value as PurchaseKind,reason:'',ref:''})}>
      {options.map(k=><option key={k} value={k}>{purchaseActionsLabels[k]}</option>)}</select></label>
    {draft.kind==='receipt_linked'?<label className="stack">Поступление<select disabled={g.frozen} value={draft.ref} onChange={e=>setDraft(d=>({...d,ref:e.target.value}))}>
      <option value="">Выберите</option>{p.receipts.map(r=><option key={r.id} value={r.id}>{r.label} · {r.quantity} шт.</option>)}</select></label>:
      draft.kind!=='submitted'&&<label className="stack">Основание<textarea disabled={g.frozen} maxLength={2000} value={draft.reason} onChange={e=>setDraft(d=>({...d,reason:e.target.value}))}/></label>}
    <span className="note">Согласование не оформляет заказ поставщику и не списывает деньги. Поступление связывается с уже учтённым складским движением.</span>
    <Feedback {...g}/><button type="submit" className="btn" disabled={g.busy||!options.includes(draft.kind)}>{g.uncertain?'Повторить отправку':'Подтвердить действие'}</button>
  </form>;
}
