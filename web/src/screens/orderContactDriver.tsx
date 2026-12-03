import {useCallback,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {api,getToken,onEvent,ApiError} from '../api.ts';
import {buildContactCommand,contactDurations,contactEndpoint,inboxEndpoint,matchesContactReceipt,
  parseContactInbox,parseContactView,sameRetryScope,contactStateLabel,type ContactAction,
  type ContactCommand,type ContactDuration,type ContactInboxItem,type ContactView} from './orderContactDriverModel.ts';

const authEvents=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
/** Session events increment a local generation even if the same bearer returns.
 * No contact state, pending command, or scope is persisted to storage. */
export function useSessionGeneration(){
  const [generation,setGeneration]=useState(0);
  useLayoutEffect(()=>{
    const invalidate=()=>setGeneration(n=>n+1);
    authEvents.forEach(e=>window.addEventListener(e,invalidate));
    return ()=>authEvents.forEach(e=>window.removeEventListener(e,invalidate));
  },[]);
  return generation;
}
export function newId(){
  if(typeof crypto.randomUUID==='function')return crypto.randomUUID();
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  const h=Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
}
type Load<T>={data:T|null;loading:boolean;error:boolean;denied:boolean};
export function useContactRead<T>(token:string,load:()=>Promise<T>,refreshOn:(event:any)=>boolean){
  const [state,setState]=useState<Load<T>>({data:null,loading:true,error:false,denied:false});
  const seq=useRef(0),mounted=useRef(false),loadRef=useRef(load),eventRef=useRef(refreshOn);
  loadRef.current=load;eventRef.current=refreshOn;
  const clear=useCallback(()=>{
    ++seq.current;
    if(mounted.current)setState({data:null,loading:true,error:false,denied:false});
  },[]);
  const reload=useCallback(async()=>{
    const n=++seq.current;
    if(!mounted.current||getToken()!==token)return;
    setState({data:null,loading:true,error:false,denied:false});
    try{
      const data=await loadRef.current();
      if(mounted.current&&seq.current===n&&getToken()===token)setState({data,loading:false,error:false,denied:false});
    }catch(e){
      if(mounted.current&&seq.current===n&&getToken()===token)setState({data:null,loading:false,
        error:!(e instanceof ApiError&&e.status===404),denied:e instanceof ApiError&&e.status===404});
    }
  },[token]);
  useEffect(()=>{
    mounted.current=true;
    if(document.visibilityState==='visible')void reload();
    const focus=()=>{if(document.visibilityState==='visible')void reload();};
    const visibility=()=>{if(document.visibilityState==='visible')void reload();else clear();};
    const off=onEvent(e=>{if(document.visibilityState==='visible'&&eventRef.current(e))void reload();});
    const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void reload();},60000);
    window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visibility);
    authEvents.forEach(e=>window.addEventListener(e,clear));
    return ()=>{mounted.current=false;++seq.current;off();window.clearInterval(timer);
      window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visibility);
      authEvents.forEach(e=>window.removeEventListener(e,clear));};
  },[reload,clear]);
  return {...(getToken()===token?state:{data:null,loading:false,error:false,denied:true}),reload};
}
type Pending={command:ContactCommand;uncertain:boolean};
function useContactActions(token:string,reload:()=>Promise<void>){
  const [pending,setPending]=useState<Pending|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const lock=useRef(false),active=useRef(true);
  useLayoutEffect(()=>{
    active.current=true;
    const invalidate=()=>{active.current=false;setPending(null);setBusy(false);setMessage('');};
    authEvents.forEach(e=>window.addEventListener(e,invalidate));
    return ()=>{active.current=false;authEvents.forEach(e=>window.removeEventListener(e,invalidate));};
  },[]);
  const live=()=>active.current&&getToken()===token;
  async function send(c:ContactCommand){
    if(lock.current||!live())return;
    lock.current=true;setBusy(true);setMessage('');setPending({command:c,uncertain:false});
    try{
      const raw=await api<unknown>('POST',contactEndpoint(c.orderId),c);
      if(!live())return;
      if(!matchesContactReceipt(raw,c))throw Error('receipt mismatch');
      setPending(null);setMessage('Решение записано. Это не подтверждение звонка или доставки уведомления.');
    }catch(e){
      if(!live())return;
      if(e instanceof ApiError&&[400,404,409].includes(e.status)){
        setPending(null);setMessage('Действие больше недоступно или состояние изменилось. Список обновлён.');
      }else{
        // A timeout or 503 can occur after commit; retain exact request only.
        setPending({command:c,uncertain:true});setMessage('Результат не подтверждён. Проверьте обновлённое состояние; не создавайте новый запрос вместо прежнего.');
      }
    }finally{
      if(live()){
        await reload();
        if(live())setBusy(false);
      }
      lock.current=false;
    }
  }
  const action=(view:ContactView,a:ContactAction,duration:ContactDuration)=>{
    if(!live()||lock.current||pending)return;
    if(a==='revoke'&&!window.confirm('Отозвать согласие на связь по прибытию исполнителя?'))return;
    if(a==='accept'&&!window.confirm('Подтвердить согласие на связь по прибытию исполнителя?'))return;
    try{
      const c=buildContactCommand(view,a,Date.now(),duration,newId);
      if(c)void send(c);else setMessage('Состояние изменилось. Обновите назначение.');
    }catch{setMessage('Не удалось создать безопасный идентификатор запроса.');}
  };
  const retry=(v:ContactView)=>{
    if(pending?.uncertain&&sameRetryScope(v,pending.command)&&live()&&!lock.current)
      void send(pending.command);
  };
  // Only discard an unresolved request when the refreshed canonical state has
  // a different scope or the user explicitly acknowledges losing the receipt.
  const forget=()=>{
    if(!busy&&window.confirm('Результат прежней операции останется неподтверждённым. Убрать возможность повторить именно этот запрос?')){
      setPending(null);setMessage('Прежний результат не подтверждён. Перед новым действием проверьте текущее состояние.');
      void reload();
    }
  };
  return {pending,busy,message,action,retry,forget};
}
type Actions=ReturnType<typeof useContactActions>;
function ContactControls({view,actions,orderNumber}:{view:ContactView;actions:Actions;orderNumber?:string}){
  const [duration,setDuration]=useState<ContactDuration>(24);
  const retry=!!actions.pending?.uncertain&&sameRetryScope(view,actions.pending.command);
  return <section className="card stack" aria-label="Контактное лицо по прибытию">
    {orderNumber&&<h3>Заявка №{orderNumber}</h3>}
    <div className="between"><b>Связь по прибытию</b><span className={'pill '+(view.state==='accepted'?'good':view.state==='expired'?'warn':'')}>{contactStateLabel(view)}</span></div>
    <p className="note">{view.viewer==='owner'?'Предложите закреплённому водителю быть контактным лицом при прибытии исполнителя.':
      'Вы можете отдельно согласиться быть контактным лицом по прибытии исполнителя.'} Это не даёт доступа к финансам, документам или переписке.</p>
    {view.expiresAt!==null&&<p className="note">Срок согласия: {new Date(view.expiresAt).toLocaleString('ru-RU')}</p>}
    {view.state==='empty'&&view.canPropose&&<label>Срок назначения
      <select className="field" value={duration} disabled={actions.busy||!!actions.pending}
        onChange={e=>{const n=Number(e.currentTarget.value);if(contactDurations.includes(n as ContactDuration))setDuration(n as ContactDuration);}}>
        <option value={1}>1 час</option><option value={24}>24 часа</option><option value={168}>7 дней</option>
      </select></label>}
    {view.canPropose&&<button type="button" className="btn" disabled={actions.busy||!!actions.pending}
      onClick={()=>actions.action(view,'propose',duration)}>Предложить водителю</button>}
    {view.canAccept&&<button type="button" className="btn" disabled={actions.busy||!!actions.pending}
      onClick={()=>actions.action(view,'accept',duration)}>Подтвердить согласие</button>}
    {view.canRevoke&&<button type="button" className="btn ghost" disabled={actions.busy||!!actions.pending}
      onClick={()=>actions.action(view,'revoke',duration)}>Отозвать согласие / назначение</button>}
    {retry&&<button type="button" className="btn ghost" disabled={actions.busy}
      onClick={()=>actions.retry(view)}>Повторить тот же запрос</button>}
    {view.state==='expired'&&<p className="note">Перед новым назначением прежнее нужно отозвать.</p>}
  </section>;
}
function Notice({actions}:{actions:Actions}){
  return <>{actions.busy&&<p role="status">Записываем решение…</p>}
    {actions.message&&<p role="status" className="note">{actions.message}</p>}
    {actions.pending?.uncertain&&<button className="btn ghost small" type="button"
      disabled={actions.busy} onClick={actions.forget}>Убрать неподтверждённый запрос</button>}</>;
}
export function OrderContactDriverPanel({accountId,orderId}:{accountId:string;orderId:string}){
  const generation=useSessionGeneration(),token=getToken();
  return token?<OrderContactForSession key={accountId+':'+orderId+':'+generation} token={token}
    accountId={accountId} orderId={orderId}/>:null;
}
function OrderContactForSession({accountId,orderId,token}:{accountId:string;orderId:string;token:string}){
  const read=useContactRead(token,async()=>{
    const v=parseContactView(await api<unknown>('GET',contactEndpoint(orderId)),accountId,orderId);
    if(!v)throw Error('invalid contact view');return v;
  },e=>e.type==='order'&&e.orderId===orderId);
  const actions=useContactActions(token,read.reload);
  if(read.denied&&!actions.pending&&!actions.message)return null;
  return <div className="stack">
    {read.loading?<p role="status" className="note">Проверяем назначение контактного лица…</p>:
      read.error?<section className="card stack"><p role="alert">Не удалось проверить назначение.</p>
        <button className="btn ghost small" type="button" onClick={()=>void read.reload()}>Обновить</button></section>:
      read.data?<ContactControls key={read.data.scopeEpoch} view={read.data} actions={actions}/>:null}
    <Notice actions={actions}/>
  </div>;
}
export function DriverContactInbox({accountId}:{accountId:string}){
  const generation=useSessionGeneration(),token=getToken();
  return token?<InboxForSession key={accountId+':'+generation} token={token} accountId={accountId}/>:null;
}
function InboxForSession({accountId,token}:{accountId:string;token:string}){
  const read=useContactRead<ContactInboxItem[]>(token,async()=>{
    const rows=parseContactInbox(await api<unknown>('GET',inboxEndpoint),accountId);
    if(!rows)throw Error('invalid contact inbox');return rows;
  },e=>e.type==='order');
  const actions=useContactActions(token,read.reload);
  if(read.denied&&!actions.message&&!actions.pending)return null;
  return <section className="stack" aria-label="Приглашения быть контактным лицом">
    <div className="between"><h2>Приглашения на связь</h2>
      <button className="btn ghost small" disabled={read.loading||actions.busy} type="button" onClick={()=>void read.reload()}>Обновить</button></div>
    {read.loading?<p role="status">Проверяем приглашения…</p>:read.error?<p role="alert">Не удалось загрузить приглашения.</p>:
      read.data?.length===0?<p className="note">Текущих приглашений нет.</p>:read.data?.map(item=>
        <ContactControls key={item.view.orderId+':'+item.view.scopeEpoch} orderNumber={item.orderNumber}
          view={item.view} actions={actions}/>)}
    <Notice actions={actions}/>
  </section>;
}
