import {useLayoutEffect,useRef,useState} from 'react';
import {api,getToken,ApiError} from '../api.ts';
import {newId,useContactRead,useSessionGeneration} from './orderContactDriver.tsx';
import {buildMechanicCommand,mechanicDurations,mechanicEndpoint,mechanicInboxEndpoint,
  matchesMechanicReceipt,mechanicStateLabel,parseMechanicInbox,parseMechanicView,sameMechanicRetryScope,
  type MechanicAction,type MechanicCommand,type MechanicDuration,type MechanicView,type MechanicInboxItem} from './orderContactMechanicModel.ts';

const authEvents=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
type Pending={command:MechanicCommand;uncertain:boolean};
function useMechanicActions(token:string,reload:()=>Promise<void>){
  const [pending,setPending]=useState<Pending|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const active=useRef(true),lock=useRef(false);
  useLayoutEffect(()=>{
    active.current=true;
    const invalidate=()=>{active.current=false;setPending(null);setBusy(false);setMessage('');};
    authEvents.forEach(e=>window.addEventListener(e,invalidate));
    return()=>{active.current=false;authEvents.forEach(e=>window.removeEventListener(e,invalidate));};
  },[]);
  const live=()=>active.current&&getToken()===token;
  async function send(c:MechanicCommand){
    if(lock.current||!live())return;
    lock.current=true;setBusy(true);setMessage('');setPending({command:c,uncertain:false});
    try{
      const raw=await api<unknown>('POST',mechanicEndpoint(c.orderId),c);
      if(!live())return;
      if(!matchesMechanicReceipt(raw,c))throw Error('receipt mismatch');
      setPending(null);setMessage('Решение записано. Звонок и доставка уведомления не подтверждены.');
    }catch(e){
      if(!live())return;
      if(e instanceof ApiError&&[400,404,409].includes(e.status)){
        setPending(null);setMessage('Назначение недоступно или изменилось. Состояние обновлено.');
      }else{
        setPending({command:c,uncertain:true});setMessage('Результат не подтверждён. Повтор возможен только для того же запроса и действующего назначения.');
      }
    }finally{
      if(live()){
        await reload();
        if(live())setBusy(false);
      }
      lock.current=false;
    }
  }
  function action(v:MechanicView,a:MechanicAction,target:string|null,duration:MechanicDuration){
    if(!live()||lock.current||pending)return;
    const prompt=a==='accept'?'Согласиться быть техническим контактным лицом по этой заявке?':
      a==='revoke'?'Отозвать согласие или назначение технического контакта?':'';
    if(prompt&&!window.confirm(prompt))return;
    try{
      const c=buildMechanicCommand(v,a,target,Date.now(),duration,newId);
      if(c)void send(c);else setMessage('Состояние изменилось. Обновите назначение.');
    }catch{setMessage('Не удалось создать безопасный идентификатор запроса.');}
  }
  function retry(v:MechanicView){
    if(pending?.uncertain&&sameMechanicRetryScope(v,pending.command)&&live()&&!lock.current)
      void send(pending.command);
  }
  function forget(){
    if(!busy&&window.confirm('Результат предыдущей операции останется неподтверждённым. Убрать возможность повтора этого запроса?')){
      setPending(null);setMessage('Перед новым действием проверьте текущее состояние.');void reload();
    }
  }
  return {pending,busy,message,action,retry,forget};
}
type Actions=ReturnType<typeof useMechanicActions>;
function Controls({view,actions,orderNumber}:{view:MechanicView;actions:Actions;orderNumber?:string}){
  const [target,setTarget]=useState(''),[duration,setDuration]=useState<MechanicDuration>(24);
  const selected=view.candidates.some(c=>c.contactId===target)?target:'';
  const disabled=actions.busy||!!actions.pending;
  return <section className="card stack" aria-label="Техническое контактное лицо">
    {orderNumber&&<h3>Заявка №{orderNumber}</h3>}
    <div className="between"><b>Связь по техническим вопросам</b>
      <span className={'pill '+(view.state==='accepted'?'good':view.state==='expired'?'warn':'')}>{mechanicStateLabel(view)}</span></div>
    <p className="note">{view.viewer==='owner'?'Предложите механику, закреплённому за этой машиной, быть техническим контактом.':
      'Вы можете отдельно согласиться быть техническим контактным лицом по этой заявке.'} Назначение не даёт прав на оплату, документы или общий доступ к заявке.</p>
    {view.state==='empty'&&!view.canPropose&&<p className="note">Нет механиков с действующим назначением на эту технику.</p>}
    {view.state!=='empty'&&view.viewer==='owner'&&view.candidates[0]&&<p><b>{view.candidates[0].name}</b></p>}
    {view.expiresAt!==null&&<p className="note">Срок согласия: {new Date(view.expiresAt).toLocaleString('ru-RU')}</p>}
    {view.canPropose&&<>
      <label>Механик<select className="field" value={selected} disabled={disabled} onChange={e=>setTarget(e.currentTarget.value)}>
        <option value="">Выберите сотрудника</option>{view.candidates.map(c=><option key={c.contactId} value={c.contactId}>{c.name}</option>)}
      </select></label>
      <label>Срок назначения<select className="field" value={duration} disabled={disabled} onChange={e=>{
        const n=Number(e.currentTarget.value) as MechanicDuration;if(mechanicDurations.includes(n))setDuration(n);}}>
        <option value={1}>1 час</option><option value={24}>24 часа</option><option value={168}>7 дней</option></select></label>
      <button className="btn" type="button" disabled={disabled||!selected} onClick={()=>actions.action(view,'propose',selected,duration)}>Предложить механику</button>
    </>}
    {view.canAccept&&<button className="btn" type="button" disabled={disabled}
      onClick={()=>actions.action(view,'accept',null,duration)}>Подтвердить согласие</button>}
    {view.canRevoke&&<button className="btn ghost" type="button" disabled={disabled}
      onClick={()=>actions.action(view,'revoke',null,duration)}>Отозвать согласие / назначение</button>}
    {view.state==='expired'&&<p className="note">Перед новым назначением прежнее нужно отозвать.</p>}
    {actions.pending?.uncertain&&sameMechanicRetryScope(view,actions.pending.command)&&
      <button className="btn ghost" type="button" disabled={actions.busy} onClick={()=>actions.retry(view)}>Повторить тот же запрос</button>}
  </section>;
}
function Notice({actions}:{actions:Actions}){
  return <>{actions.busy&&<p role="status">Записываем решение…</p>}{actions.message&&<p role="status" className="note">{actions.message}</p>}
    {actions.pending?.uncertain&&<button className="btn ghost small" type="button" disabled={actions.busy}
      onClick={actions.forget}>Убрать неподтверждённый запрос</button>}</>;
}
export function OrderContactMechanicPanel({accountId,orderId}:{accountId:string;orderId:string}){
  const generation=useSessionGeneration(),token=getToken();
  return token?<OrderForSession key={accountId+':'+orderId+':'+generation} token={token}
    accountId={accountId} orderId={orderId}/>:null;
}
function OrderForSession({accountId,orderId,token}:{accountId:string;orderId:string;token:string}){
  const read=useContactRead(token,async()=>{
    const v=parseMechanicView(await api<unknown>('GET',mechanicEndpoint(orderId)),accountId,orderId);
    if(!v)throw Error('invalid mechanic view');return v;
  },e=>e.type==='fleet_staff'||e.type==='order'&&e.orderId===orderId);
  const actions=useMechanicActions(token,read.reload);
  if(read.denied&&!actions.pending&&!actions.message)return null;
  return <div className="stack">
    {read.loading?<p role="status" className="note">Проверяем технический контакт…</p>:
      read.error?<section className="card stack"><p role="alert">Не удалось проверить назначение механика.</p>
        <button className="btn ghost small" type="button" onClick={()=>void read.reload()}>Обновить</button></section>:
      read.data?<Controls key={read.data.scopeEpoch} view={read.data} actions={actions}/>:null}
    <Notice actions={actions}/>
  </div>;
}
export function MechanicContactInbox({accountId}:{accountId:string}){
  const generation=useSessionGeneration(),token=getToken();
  return token?<InboxForSession key={accountId+':'+generation} accountId={accountId} token={token}/>:null;
}
function InboxForSession({accountId,token}:{accountId:string;token:string}){
  const read=useContactRead<MechanicInboxItem[]>(token,async()=>{
    const rows=parseMechanicInbox(await api<unknown>('GET',mechanicInboxEndpoint),accountId);
    if(!rows)throw Error('invalid mechanic inbox');return rows;
  },e=>e.type==='fleet_staff'||e.type==='order');
  const actions=useMechanicActions(token,read.reload);
  if(read.denied&&!actions.message&&!actions.pending)return null;
  return <section className="stack" aria-label="Технические приглашения">
    <div className="between"><h2>Приглашения на техническую связь</h2>
      <button className="btn ghost small" type="button" disabled={read.loading||actions.busy} onClick={()=>void read.reload()}>Обновить</button></div>
    {read.loading?<p role="status">Проверяем приглашения…</p>:read.error?<p role="alert">Не удалось загрузить приглашения.</p>:
      read.data?.length===0?<p className="note">Текущих технических приглашений нет.</p>:read.data?.map(item=>
        <Controls key={item.view.orderId+':'+item.view.scopeEpoch} view={item.view} actions={actions} orderNumber={item.orderNumber}/>)}
    <Notice actions={actions}/>
  </section>;
}
