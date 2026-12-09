import {useEffect,useRef,useState} from 'react';
import {ApiError,getToken,post} from '../api.ts';
import {type PartsView} from './orderPartsRecommendationView.ts';
import {proposalPayload,reviewPayload,verifyMutationReply,matchesPartsMutation,samePartsRevision,validPartsQuantity,type DraftRow,type Mutation} from './orderPartsRecommendationActions.ts';

type Props={current:PartsView|null;readStatus:'loading'|'error'|'ready';readGeneration:number;orderId:string;vehicleId:string;token:string;role:'client'|'master';onRefresh:()=>void;onLock:(locked:boolean)=>void};
function newId(){return globalThis.crypto.randomUUID();}
function initialRows(current:PartsView|null):DraftRow[]{
  return current?.recommendation.rows.map(row=>({id:row.id,name:row.name,article:row.article??'',quantity:String(row.quantity),purpose:row.purpose}))??[];
}
export function OrderPartsRecommendationEditor({current,readStatus,readGeneration,orderId,vehicleId,token,role,onRefresh,onLock}:Props){
  const [base,setBase]=useState(current);
  const [online,setOnline]=useState(()=>navigator.onLine!==false);
  const [confirmed,setConfirmed]=useState(false);
  const [draft,setDraft]=useState(()=>initialRows(current));
  const [choices,setChoices]=useState<Record<string,string>>({});
  const [open,setOpen]=useState(false);
  const [message,setMessage]=useState('');
  const [pending,setPending]=useState<Mutation|null>(null);
  const [busy,setBusy]=useState(false);
  const [blocked,setBlocked]=useState(false);
  const [blockedAt,setBlockedAt]=useState(-1);
  const inFlight=useRef(false);
  const frozen=useRef<Mutation|null>(null);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const authorized=()=>alive.current&&getToken()===token;
  const changed=!samePartsRevision(base,current);
  const editable=!pending&&!busy&&!blocked&&!changed&&readStatus==='ready'&&(role==='master'||!!current&&current.decisions===null);
  useEffect(()=>{const update=()=>setOnline(navigator.onLine!==false);window.addEventListener('online',update);window.addEventListener('offline',update);return()=>{window.removeEventListener('online',update);window.removeEventListener('offline',update);};},[]);
  useEffect(()=>{
    if(readStatus!=='ready'||busy)return;
    if(pending&&matchesPartsMutation(current,pending)){
      frozen.current=null;setPending(null);setBlocked(false);setConfirmed(false);setBase(current);setDraft(initialRows(current));setChoices({});setOpen(false);onLock(false);
      setMessage('Отправленный результат подтверждён актуальным списком.');
    }else if(pending&&changed){
      setBlocked(true);setMessage(confirmed?'Отправка подтверждена сервером; в списке уже другая редакция.':'В актуальном списке другая редакция. Результат исходного запроса не подтверждён. Сравните изменения перед новой отправкой.');
    }else if(!pending&&!open&&changed){setBase(current);setDraft(initialRows(current));setChoices({});}
  },[current,readStatus,busy,pending,changed,open,confirmed]);
  function rebase(){
    if(readStatus!=='ready'||busy||!authorized()||blocked&&readGeneration<=blockedAt)return;
    if(!window.confirm(role==='master'?'Сопоставьте свой черновик с актуальным списком выше. Перенести черновик в новую редакцию?':'Сбросить прежние решения и выбрать их для актуальной редакции?'))return;
    frozen.current=null;setPending(null);setBlocked(false);setConfirmed(false);setBase(current);if(role==='client')setChoices({});onLock(false);setMessage('Черновик не отправлен. Проверьте позиции перед новой отправкой.');
  }
  const update=(id:string,field:Exclude<keyof DraftRow,'id'>,value:string)=>{
    if(editable&&!inFlight.current&&!frozen.current)setDraft(rows=>rows.map(row=>row.id===id?{...row,[field]:value}:row));
  };
  async function send(mutation:Mutation){
    if(!authorized()||inFlight.current||blocked||confirmed||changed||readStatus==='loading'||navigator.onLine===false)return;
    if(frozen.current&&frozen.current!==mutation)return;
    frozen.current=mutation;inFlight.current=true;setPending(mutation);setBusy(true);onLock(true);setMessage('');
    try{
      const result=await post('/api/orders/'+orderId+'/parts-recommendation/'+mutation.kind,mutation.body);
      if(!authorized())return;
      verifyMutationReply(result,mutation,orderId,vehicleId);
      setConfirmed(true);setMessage('Отправка подтверждена сервером. Проверяем актуальный список.');onRefresh();
    }catch(error){
      if(!authorized())return;
      if(error instanceof ApiError&&error.status===429){
        setMessage('Слишком много запросов. После паузы повторите тот же запрос или проверьте список.');
      }else if(error instanceof ApiError&&error.status>=400&&error.status<500){
        setBlocked(true);setBlockedAt(readGeneration);
        if([401,403,404].includes(error.status))onRefresh();
        setMessage('Сервер не принял отправку. Обновите список и проверьте актуальную редакцию.');
      }else{
        setMessage('Результат отправки неизвестен. Повторите тот же запрос или проверьте актуальный список.');
      }
    }finally{
      inFlight.current=false;
      if(authorized())setBusy(false);
    }
  }
  function prepare(){
    if(!authorized()||inFlight.current||frozen.current||!editable||navigator.onLine===false)return;
    try{
      const mutation:Mutation=role==='master'
        ?{kind:'submit',body:proposalPayload(current,orderId,vehicleId,current?.recommendation.id??newId(),draft)}
        :{kind:'decide',body:reviewPayload(current!,choices,orderId,vehicleId)};
      void send(mutation);
    }catch{setMessage(role==='master'?'Проверьте название, назначение и целое количество каждой позиции.':'Выберите решение по каждой позиции.');}
  }
  if(getToken()!==token)return null;
  if(!open)return <>
    {message&&<span role="status">{message}</span>}
    {readStatus==='ready'&&(role==='master'||current&&current.decisions===null)&&<button type="button" className="btn ghost small" onClick={()=>{setMessage('');setOpen(true);}}>
      {role==='master'?(current?'Подготовить новую редакцию':'Составить список запчастей'):'Согласовать позиции'}
    </button>}
  </>;
  return <section className="card flat col" aria-label={role==='master'?'Редактор запчастей':'Согласование запчастей'}>
    <span className="note">{role==='master'?'Новая редакция требует нового решения клиента.':'Выберите решение по каждой позиции. Это не заказ и не оплата.'}</span>
    {!online&&<span role="status">Нет сети. Черновик сохранён в открытой форме; отправка доступна после восстановления связи.</span>}
    {changed&&<span role="status">Редакция изменилась. Сравните черновик с актуальным списком; отправка заблокирована.</span>}
    <fieldset disabled={!editable} style={{border:0,padding:0,margin:0,minWidth:0}}>
      {role==='master'?<>
        {draft.map((row,index)=><div className="card flat col" key={row.id}>
          <b>Позиция {index+1}</b>
          <label>Название<input value={row.name} maxLength={160} onChange={e=>update(row.id,'name',e.target.value)}/></label>
          <label>Артикул (если известен)<input value={row.article} maxLength={80} onChange={e=>update(row.id,'article',e.target.value)}/></label>
          <label>Количество (1–10000)<input value={row.quantity} inputMode="numeric" maxLength={5} aria-invalid={!validPartsQuantity(row.quantity)} aria-describedby={!validPartsQuantity(row.quantity)?'parts-qty-'+row.id:undefined} onChange={e=>update(row.id,'quantity',e.target.value)}/>{!validPartsQuantity(row.quantity)&&<span id={'parts-qty-'+row.id} role="status">Позиция {index+1}: укажите целое число от 1 до 10000.</span>}</label>
          <label>Назначение<textarea value={row.purpose} maxLength={500} onChange={e=>update(row.id,'purpose',e.target.value)}/></label>
          <button type="button" className="btn ghost small" onClick={()=>{if(!frozen.current)setDraft(rows=>rows.filter(item=>item.id!==row.id));}}>Удалить позицию</button>
        </div>)}
        <button type="button" className="btn ghost small" disabled={draft.length>=100} onClick={()=>{
          if(frozen.current)return;
          try{const id=newId();setDraft(rows=>rows.length>=100?rows:[...rows,{id,name:'',article:'',quantity:'1',purpose:''}]);}
          catch{setMessage('Не удалось создать идентификатор позиции. Откройте защищённое подключение.');}
        }}>Добавить позицию</button>
      </>:(base?.recommendation.rows??[]).map(row=><div className="card flat col" key={row.id}>
        <b>{row.name} · {row.quantity} шт.</b>
        {row.article&&<span>Артикул: {row.article}</span>}
        <label>Решение<select aria-label="Решение" value={choices[row.id]??''} onChange={e=>{
          if(!frozen.current)setChoices(previous=>({...previous,[row.id]:e.target.value}));
        }}><option value="">Выберите решение</option><option value="accept">Согласовать</option><option value="reject">Отклонить</option></select></label>
      </div>)}
    </fieldset>
    {message&&<span role="alert">{message}</span>}
    {busy?<span role="status">Отправляем…</span>:pending?<>
      {!blocked&&!confirmed&&!changed&&<button type="button" className="btn" disabled={!online||readStatus==='loading'} onClick={()=>void send(pending)}>Повторить тот же запрос</button>}
      <button type="button" className="btn ghost small" disabled={!online||readStatus==='loading'} onClick={onRefresh}>Проверить актуальный список</button>
    {(blocked||changed)&&readStatus==='ready'&&(!blocked||readGeneration>blockedAt)&&<button type="button" className="btn ghost small" onClick={rebase}>Сопоставить с актуальной редакцией</button>}
    </>:<>
      {changed&&readStatus==='ready'&&<button type="button" className="btn ghost small" onClick={rebase}>Сопоставить с актуальной редакцией</button>}
      <button type="button" className="btn" onClick={prepare} disabled={!editable||!online||(role==='master'?draft.length===0||draft.some(row=>!validPartsQuantity(row.quantity)):!current||current.decisions!==null||current.recommendation.rows.some(row=>!['accept','reject'].includes(choices[row.id])))}>
        {role==='master'?'Отправить список клиенту':'Отправить решения клиента'}
      </button>
      <button type="button" className="btn ghost small" onClick={()=>{setOpen(false);setBase(current);setDraft(initialRows(current));setChoices({});setMessage('');}}>Отменить черновик</button>
    </>}
  </section>;
}
