import { useEffect, useState } from 'react';
import { get, getToken } from '../api.ts';
import { OrderPartsRecommendationEditor } from './orderPartsRecommendationEditor.tsx';
import { decodePartsView, isPartsViewId, type PartsView } from './orderPartsRecommendationView.ts';

type Props={enabled:unknown;accountId:string;role:'client'|'master';orderId:string;vehicleId:string};
type State={generation:number;token:string;status:'loading'|'error'|'ready';data:PartsView|null};

// Only mount when the canonical order detail explicitly advertises availability.
// The server independently authorizes all reads and writes.
export function OrderPartsRecommendationPanel(props:Props){
  if(props.enabled!==true||!getToken()||!isPartsViewId(props.accountId)||!isPartsViewId(props.orderId)||
      !isPartsViewId(props.vehicleId)||!['client','master'].includes(props.role))return null;
  return <BoundPanel key={JSON.stringify([props.accountId,props.role,props.orderId,props.vehicleId])}
    orderId={props.orderId} vehicleId={props.vehicleId} role={props.role}/>;
}
function BoundPanel({orderId,vehicleId,role}:{orderId:string;vehicleId:string;role:'client'|'master'}){
  const [token]=useState(getToken);
  const [revoked,setRevoked]=useState(false);
  useEffect(()=>{
    const changed=()=>setRevoked(true);
    window.addEventListener('traksos-auth-external-change',changed);
    return ()=>window.removeEventListener('traksos-auth-external-change',changed);
  },[]);
  // Do not bind old order/account props to a newly installed bearer token.
  // Reopen the order after a session change.
  if(revoked||!token||getToken()!==token)return null;
  return <ReadPanel orderId={orderId} vehicleId={vehicleId} token={token} role={role}/>;
}
function ReadPanel({orderId,vehicleId,token,role}:{orderId:string;vehicleId:string;token:string;role:'client'|'master'}){
  const [generation,setGeneration]=useState(0);
  const [locked,setLocked]=useState(false);
  const refresh=()=>{setLocked(false);setGeneration(n=>n+1);};
  const [state,setState]=useState<State|null>(null);
  useEffect(()=>{
    let alive=true;
    if(getToken()!==token)return;
    setState({generation,token,status:'loading',data:null});
    void (async()=>{
      try{
        const response=await get('/api/orders/'+orderId+'/parts-recommendation');
        const data=decodePartsView(response,orderId,vehicleId);
        if(alive&&getToken()===token)setState({generation,token,status:'ready',data});
      }catch{
        if(alive&&getToken()===token)setState({generation,token,status:'error',data:null});
      }
    })();
    return ()=>{alive=false;};
  },[generation,orderId,vehicleId,token]);
  if(getToken()!==token)return null;
  const current=state?.generation===generation&&state.token===token?state:null;
  const data=current?.data;
  const decisions=new Map(data?.decisions?.map(row=>[row.id,row.decision]));
  return <section className="card stack" aria-label="Рекомендованные запчасти">
    <div className="row">
      <b>Рекомендованные запчасти</b>
      <button type="button" className="btn ghost small" onClick={refresh}
        disabled={locked||!current||current.status==='loading'}>Обновить</button>
    </div>
    <span className="note">Список рекомендаций. Цена, наличие, применяемость, покупка и установка не подтверждены.</span>
    {!current||current.status==='loading'?<span role="status" className="note">Загружаем актуальный список…</span>:
      current.status==='error'?<span role="alert">Не удалось получить актуальный список. Повторите загрузку.</span>:
      !data?<span className="note">Мастер ещё не отправил список запчастей.</span>:
      <>
        <span className="note">Редакция №{data.recommendation.revision} · {data.decisions===null?'Ожидает решения клиента':'Решение клиента сохранено'}</span>
        {data.recommendation.rows.map(row=><div className="card flat col" key={row.id}>
          <b>{row.name}</b>
          {row.article&&<span>Артикул: {row.article}</span>}
          <span>Количество: {row.quantity}</span>
          <span>{row.purpose}</span>
          <span className="note">{decisions.get(row.id)==='accept'?'Согласовано клиентом':decisions.get(row.id)==='reject'?'Отклонено клиентом':'Решение не принято'}</span>
        </div>)}
      </>}
    {current?.status==='ready'&&<OrderPartsRecommendationEditor key={generation} current={data??null}
      role={role} orderId={orderId} vehicleId={vehicleId} token={token} onLock={setLocked} onRefresh={refresh}/>}
  </section>;
}
