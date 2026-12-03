import {useEffect,useRef,useState} from 'react';
import {api,getToken} from '../api.ts';
import {decodeDistantOffers,decodeDistantReceipt,formatDistantPrice,type DistantOfferView} from './sosDistantOfferView.ts';

interface Props {enabled:boolean;orderId:string;accountId:string;status:string}
export function SosDistantOfferPanel(p:Props){
  if(p.enabled!==true||p.status!=='no_performer'||!p.accountId||!p.orderId)return null;
  return <Bound key={p.accountId+':'+p.orderId} {...p}/>;
}
function Bound({orderId,accountId}:Props){
  const token=useRef(getToken()),live=useRef(false),revoked=useRef(false);
  const request=useRef<AbortController|null>(null);
  const [data,setData]=useState<ReturnType<typeof decodeDistantOffers>>(null);
  const [choice,setChoice]=useState<{offer:DistantOfferView;decision:'accept'|'decline'}|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [now,setNow]=useState(Date.now());
  const path='/api/orders/'+encodeURIComponent(orderId)+'/distant-offers';
  const current=()=>live.current&&!revoked.current&&!!token.current&&getToken()===token.current&&!document.hidden;
  function clear(){
    request.current?.abort();request.current=null;
    setBusy(false);setData(null);setChoice(null);setMessage('');
  }
  useEffect(()=>{
    live.current=true;
    const onSession=()=>{revoked.current=true;clear();};
    const onVisibility=()=>{if(document.hidden)clear();};
    const onOffline=()=>clear();
    window.addEventListener('traksos-auth-session-change',onSession);
    document.addEventListener('visibilitychange',onVisibility);
    window.addEventListener('offline',onOffline);
    const ticker=window.setInterval(()=>setNow(Date.now()),1000);
    return ()=>{
      live.current=false;request.current?.abort();
      window.clearInterval(ticker);
      window.removeEventListener('traksos-auth-session-change',onSession);
      document.removeEventListener('visibilitychange',onVisibility);
      window.removeEventListener('offline',onOffline);
    };
  },[path]);
  async function load(){
    if(!current()||request.current)return;
    const c=new AbortController();request.current=c;
    setBusy(true);setData(null);setChoice(null);setMessage('');
    try{
      const raw=await api('GET',path,undefined,{signal:c.signal});
      if(!current()||request.current!==c)return;
      const decoded=decodeDistantOffers(raw,orderId,accountId,Date.now());
      if(!decoded)throw Error('Invalid response');
      setNow(Date.now());setData(decoded);
    }catch{
      if(current()&&request.current===c)setMessage('Не удалось получить актуальные предложения. Повторите запрос.');
    }finally{
      if(request.current===c){request.current=null;if(current())setBusy(false);}
    }
  }
  async function submit(){
    if(!choice||!current()||request.current||!data?.offers.some(o=>o===choice.offer))return;
    if(Date.now()>=Date.parse(choice.offer.expiresAt)){setChoice(null);setData(null);setMessage('Срок предложения истёк. Обновите список.');return;}
    const c=new AbortController();request.current=c;setBusy(true);setMessage('');
    try{
      const raw=await api('POST',path+'/decision',{terms:choice.offer,decision:choice.decision,explicitlyConfirmed:true},{signal:c.signal});
      if(!current()||request.current!==c)return;
      if(!decodeDistantReceipt(raw,choice.decision))throw Error('Invalid receipt');
      setMessage(choice.decision==='accept'?'Согласие зафиксировано. Исполнитель ещё не назначен, списания не было.':'Отказ зафиксирован. Можно продолжить поиск или отменить заявку.');
    }catch{
      if(current()&&request.current===c)setMessage('Результат не подтверждён. Обновите предложения перед повторным действием.');
    }finally{
      if(request.current===c){
        request.current=null;
        if(current()){setBusy(false);setData(null);setChoice(null);}
      }
    }
  }
  const time=(v:string)=>new Date(v).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});
  const offers=data?.offers.filter(o=>Date.parse(o.expiresAt)>now)??[];
  if(revoked.current)return null;
  return <section className="card">
    <h3>Дальняя подача</h3>
    <p>Если рядом нет мастера, можно рассмотреть отдельное предложение на более позднее время. Согласие не назначает исполнителя и не списывает деньги.</p>
    <button className="btn" disabled={busy} onClick={()=>void load()}>{busy?'Загрузка…':'Обновить предложения'}</button>
    {message&&<p role="status">{message}</p>}
    {data?.acceptedIntent&&<p>Согласие уже зафиксировано. Это не подтверждение назначения или оплаты.</p>}
    {data&&!data.acceptedIntent&&offers.length===0&&<p>Доступных предложений нет. Можно продолжить поиск или отменить заявку.</p>}
    {offers.map(o=><div key={o.offerId+':'+o.revision} className="card">
      <strong>Подача: {formatDistantPrice(o.callOutTotalKopecks)}</strong>
      <p>Предложенное окно прибытия: {time(o.arrivalFrom)} — {time(o.arrivalTo)} (местное время устройства).</p>
      <p>{o.roadEtaMinutes===null?'Дорожное время не подтверждено.':'Оценка дорожного времени: '+o.roadEtaMinutes+' мин.'} Действует до {time(o.expiresAt)}.</p>
      <button className="btn" disabled={busy} onClick={()=>setChoice({offer:o,decision:'accept'})}>Рассмотреть согласие</button>
      <button className="btn" disabled={busy} onClick={()=>setChoice({offer:o,decision:'decline'})}>Отказаться</button>
      {choice?.offer===o&&<div role="group" aria-label="Подтверждение решения">
        <p>{choice.decision==='accept'?'Подтвердите согласие на подачу за '+formatDistantPrice(o.callOutTotalKopecks)+'.':'Подтвердите отказ от этого предложения.'}</p>
        <button className="btn" disabled={busy} onClick={()=>void submit()}>Подтвердить</button>
        <button className="btn" disabled={busy} onClick={()=>setChoice(null)}>Назад</button>
      </div>}
    </div>)}
  </section>;
}
