import { useEffect, useId, useState } from 'react';
import { ApiError, get, getToken } from '../api.ts';
import { OrderPartsRecommendationEditor } from './orderPartsRecommendationEditor.tsx';
import { decodePartsView, isPartsViewId, type PartsView } from './orderPartsRecommendationView.ts';

type Props={enabled:unknown;archived?:boolean;accountId:string;role:'client'|'master';orderId:string;vehicleId:string};
type State={generation:number;token:string;status:'loading'|'error'|'ready';data:PartsView|null};

// Only mount when the canonical order detail explicitly advertises availability.
// The server independently authorizes all reads and writes.
export function OrderPartsRecommendationPanel(props:Props){
  if(props.enabled!==true||!getToken()||!isPartsViewId(props.accountId)||!isPartsViewId(props.orderId)||
      !isPartsViewId(props.vehicleId)||!['client','master'].includes(props.role))return null;
  return <BoundPanel key={JSON.stringify([props.accountId,props.role,props.orderId,props.vehicleId,props.archived===true])}
    orderId={props.orderId} vehicleId={props.vehicleId} role={props.role} archived={props.archived===true}/>;
}
function BoundPanel({orderId,vehicleId,role,archived}:{orderId:string;vehicleId:string;role:'client'|'master';archived:boolean}){
  const [token]=useState(getToken);
  const [revoked,setRevoked]=useState(false);
  const [open,setOpen]=useState(false);
  const detailsId=useId();
  useEffect(()=>{
    const changed=()=>setRevoked(true);
    window.addEventListener('traksos-auth-session-change',changed);
    return ()=>window.removeEventListener('traksos-auth-session-change',changed);
  },[]);
  // Do not bind old order/account props to a newly installed bearer token.
  // Reopen the order after a session change.
  if(revoked||!token||getToken()!==token)return null;
  const panel=<ReadPanel orderId={orderId} vehicleId={vehicleId} token={token} role={role} archived={archived}/>;
  if(!archived)return panel;
  return <section className="stack" aria-label="Рекомендации специалиста">
    <button type="button" className="btn ghost small" aria-expanded={open} aria-controls={detailsId}
      onClick={()=>setOpen(!open)}>Рекомендации специалиста</button>
    <div id={detailsId} hidden={!open}>{open&&panel}</div>
  </section>;
}
function ReadPanel({orderId,vehicleId,token,role,archived}:{orderId:string;vehicleId:string;token:string;role:'client'|'master';archived:boolean}){
  const [generation,setGeneration]=useState(0);
  const [locked,setLocked]=useState(false);
  const refresh=()=>{setGeneration(n=>n+1);};
  const [state,setState]=useState<State|null>(null);
  const [hadReady,setHadReady]=useState(false);
  useEffect(()=>{
    let alive=true;
    if(getToken()!==token)return;
    setState(previous=>({generation,token,status:'loading',data:previous?.data??null}));
    void (async()=>{
      try{
        const response=await get('/api/orders/'+orderId+'/parts-recommendation'+(archived?'/history':''));
        const data=decodePartsView(response,orderId,vehicleId);
        if(alive&&getToken()===token){setState({generation,token,status:'ready',data});setHadReady(true);}
      }catch(error){
        if(alive&&getToken()===token){
          // Only transient transport failures preserve an already authorized editor.
          const transient=error instanceof ApiError&&(error.status===429||error.status>=500||error.status===0);
          setState(previous=>({generation,token,status:'error',data:transient?previous?.data??null:null}));
          if(!transient){setLocked(false);setHadReady(false);}
        }
      }
    })();
    return ()=>{alive=false;};
  },[generation,orderId,vehicleId,token,archived]);
  if(getToken()!==token)return null;
  const current=state?.token===token?state:null;
  const status=current?.generation===generation?current.status:'loading';
  const data=current?.data;
  const decisions=new Map(data?.decisions?.map(row=>[row.id,row.decision]));
  return <section className="card stack" aria-label="Рекомендованные запчасти">
    <div className="row">
      <b>{archived?'Сохранённые рекомендации':'Рекомендованные запчасти'}</b>
      <button type="button" className="btn ghost small" onClick={refresh}
        disabled={locked||status==='loading'}>Обновить</button>
    </div>
    <span className="note">{archived?'Список из завершённой заявки. Изменять позиции и решения нельзя. Этот список не подтверждает цену, наличие, применяемость, покупку или установку.':'Список рекомендаций. Цена, наличие, применяемость, покупка и установка не подтверждены.'}</span>
    {status==='loading'?<span role="status" className="note">Загружаем актуальный список…</span>:
      status==='error'?<span role="alert">Не удалось получить актуальный список. Повторите загрузку.</span>:
      !data?<span className="note">{archived?'В этой заявке нет сохранённых рекомендаций.':'Мастер ещё не отправил список запчастей.'}</span>:
      <>
        <span className="note">Редакция №{data.recommendation.revision} · {data.decisions===null?(archived?'Решение не сохранено':'Ожидает решения клиента'):'Решение клиента сохранено'}</span>
        {data.recommendation.rows.map(row=><div className="card flat col" key={row.id}>
          <b>{row.name}</b>
          {row.article&&(archived?<ArchivedArticle key={row.article} article={row.article} token={token}/>
            :<span>Артикул: {row.article}</span>)}
          <span>Количество: {row.quantity}</span>
          <span>{row.purpose}</span>
          <span className="note">{decisions.get(row.id)==='accept'?'Согласовано клиентом':decisions.get(row.id)==='reject'?'Отклонено клиентом':'Решение не принято'}</span>
        </div>)}
      </>}
    {!archived&&hadReady&&<OrderPartsRecommendationEditor current={data??null} readStatus={status} readGeneration={generation}
      role={role} orderId={orderId} vehicleId={vehicleId} token={token} onLock={setLocked} onRefresh={refresh}/>}
  </section>;
}

function ArchivedArticle({article,token}:{article:string;token:string}){
 const [status,setStatus]=useState<'idle'|'copying'|'copied'|'manual'>('idle');
 const copy=async()=>{
  if(status==='copying'||getToken()!==token)return;
  setStatus('copying');
  try{
   if(!navigator.clipboard?.writeText)throw Error('clipboard unavailable');
   await navigator.clipboard.writeText(article);
   if(getToken()===token)setStatus('copied');
  }catch{if(getToken()===token)setStatus('manual');}
 };
 return <div className="stack" style={{minWidth:0}}>
  <span style={{overflowWrap:'anywhere'}}>Артикул: {article}</span>
  <button type="button" className="btn ghost small" aria-label={'Скопировать артикул '+article}
    aria-disabled={status==='copying'} onClick={()=>void copy()}
    style={{alignSelf:'flex-start',maxWidth:'100%',minHeight:44}}>
    {status==='copying'?'Копируем…':'Скопировать артикул'}
  </button>
  <span className="note" role="status">{status==='copied'?'Артикул скопирован.':
    status==='manual'?'Не удалось скопировать. Выделите артикул и скопируйте вручную.':''}</span>
 </div>;
}
