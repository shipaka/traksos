import {useEffect,useRef,useState} from 'react';
import {api,getToken} from '../api.ts';
import {SERVICES} from '../dict.ts';
import {formatDistantPrice} from './sosDistantOfferView.ts';
import {decodeGrantInbox,decodeGrantPreview,decodeGrantAction,grantKey,grantStateLabels,
  type GrantItem,type GrantPreview,type GrantCursor} from './sosDistantPerformerView.ts';

interface Props {enabled:boolean;accountId:string}
/** Not mounted. Live policy and execution composition require approval. */
export function SosDistantPerformerPanel(p:Props){
  if(p.enabled!==true||!p.accountId)return null;
  return <Bound key={p.accountId}/>;
}
const path='/api/performer/distant-offers/';
const time=(v:string)=>new Date(v).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'});
function Bound(){
  const bearer=useRef(getToken()),live=useRef(false),revoked=useRef(false);
  const inflight=useRef<AbortController|null>(null);
  const [page,setPage]=useState<ReturnType<typeof decodeGrantInbox>>(null);
  const [preview,setPreview]=useState<GrantPreview|null>(null);
  const [withdraw,setWithdraw]=useState<GrantItem|null>(null);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [now,setNow]=useState(Date.now());
  const current=()=>live.current&&!revoked.current&&!!bearer.current&&getToken()===bearer.current&&!document.hidden;
  function clear(){
    inflight.current?.abort();inflight.current=null;
    setPage(null);setPreview(null);setWithdraw(null);setMessage('');setBusy(false);
  }
  useEffect(()=>{
    live.current=true;
    const session=()=>{revoked.current=true;clear();};
    const visibility=()=>{if(document.hidden)clear();};
    const offline=()=>clear();
    window.addEventListener('traksos-auth-session-change',session);
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('offline',offline);
    const ticker=window.setInterval(()=>setNow(Date.now()),1000);
    return ()=>{
      live.current=false;inflight.current?.abort();inflight.current=null;
      window.clearInterval(ticker);
      window.removeEventListener('traksos-auth-session-change',session);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('offline',offline);
    };
  },[]);
  async function run(action:string,body:unknown,apply:(raw:unknown)=>void,failed:string){
    if(!current()||inflight.current)return;
    const c=new AbortController();inflight.current=c;setBusy(true);setMessage('');
    try{
      const raw=await api('POST',path+action,body,{signal:c.signal});
      if(current()&&inflight.current===c)apply(raw);
    }catch{
      if(current()&&inflight.current===c){
        setPage(null);setPreview(null);setWithdraw(null);setMessage(failed);
      }
    }finally{
      if(inflight.current===c){inflight.current=null;if(current())setBusy(false);}
    }
  }
  function load(after:GrantCursor|null){
    if(!current()||inflight.current)return;
    setPage(null);setPreview(null);setWithdraw(null);
    void run('inbox',{after},raw=>{
      const result=decodeGrantInbox(raw,after);
      if(!result)throw Error('Invalid inbox');
      setPage(result);setNow(Date.now());
    },'Не удалось загрузить список. Обновите предложения.');
  }
  function inspect(item:GrantItem){
    if(item.state!=='pending'||Date.now()>=Date.parse(item.offer.expiresAt)||!current()||inflight.current)return;
    setPreview(null);setWithdraw(null);
    void run('preview',grantKey(item.offer),raw=>{
      const p=decodeGrantPreview(raw,grantKey(item.offer));
      if(!p||!p.compensation||!p.digest||Date.now()>=Date.parse(p.expiresAt))throw Error('Invalid preview');
      setPreview(p);setNow(Date.now());
    },'Условия изменились или предложение недоступно. Обновите список.');
  }
  function confirm(){
    if(!preview||!preview.compensation||!preview.digest||Date.now()>=Date.parse(preview.expiresAt)||!current()||inflight.current)return;
    const body={...grantKey(preview),digest:preview.digest,explicitlyConfirmed:true};
    void run('confirm',body,raw=>{
      if(!decodeGrantAction(raw,'confirm'))throw Error('Invalid receipt');
      setPage(null);setPreview(null);
      setMessage('Согласие зафиксировано, предложение опубликовано. Назначения ещё нет.');
    },'Результат не подтверждён. Обновите список перед повторным действием.');
  }
  function revoke(){
    if(!withdraw?.mayWithdraw||!current()||inflight.current)return;
    void run('withdraw',grantKey(withdraw.offer),raw=>{
      if(!decodeGrantAction(raw,'withdraw'))throw Error('Invalid receipt');
      setPage(null);setWithdraw(null);
      setMessage('Согласие на предложение отозвано. Это не отменяет уже назначенную заявку.');
    },'Результат отзыва не подтверждён. Обновите список.');
  }
  const terms=(p:GrantPreview)=><>
    <p>Стоимость подачи для клиента: <strong>{formatDistantPrice(p.callOutTotalKopecks)}</strong>.</p>
    {p.compensation?<dl>
      <dt>Ваша стоимость подачи до комиссии</dt><dd>{formatDistantPrice(p.compensation.grossCallOutKopecks)}</dd>
      <dt>Комиссия за подачу</dt><dd>{formatDistantPrice(p.compensation.performerCommissionKopecks)}</dd>
      <dt>Ожидаемое вознаграждение за подачу</dt><dd><strong>{formatDistantPrice(p.compensation.performerNetCallOutKopecks)}</strong></dd>
    </dl>:<p>Расчёт вознаграждения не подтверждён. Публикация недоступна без актуального расчёта.</p>}
    <p>Только подача, без последующих работ, запчастей, баллов и иных корректировок. Это не выплата.</p>
    <p>Окно прибытия: {time(p.arrivalFrom)} — {time(p.arrivalTo)} (местное время устройства).</p>
    <p>{p.roadEtaMinutes===null?'Дорожное время не подтверждено.':'Оценка дороги: '+p.roadEtaMinutes+' мин.'} Действует до {time(p.expiresAt)}.</p>
  </>;
  if(revoked.current)return null;
  return <section className="card">
    <h3>Дальние предложения</h3>
    <p>Здесь только приглашения, выданные вам. Публикация предложения не назначает заявку и не гарантирует оплату.</p>
    <button className="btn" disabled={busy} onClick={()=>load(null)}>{busy?'Загрузка…':'Обновить список'}</button>
    {message&&<p role="status">{message}</p>}
    {page&&page.items.length===0&&<p>На этой странице предложений нет.</p>}
    {page?.items.map(item=><div className="card" key={item.offer.offerId+':'+item.offer.revision}>
      <strong>{grantStateLabels[item.state]}</strong>
      <p>Услуга: {SERVICES[item.offer.service]?.name??item.offer.service}. Редакция {item.offer.revision}.</p>
      {terms(item.offer)}
      {item.customerDecision&&<p>Историческое решение клиента: {item.customerDecision==='accept'?'согласие':'отказ'}.</p>}
      {item.state==='pending'&&Date.parse(item.offer.expiresAt)>now&&<button className="btn" disabled={busy} onClick={()=>inspect(item)}>Посмотреть условия</button>}
      {item.mayWithdraw&&<button className="btn" disabled={busy} onClick={()=>{setPreview(null);setWithdraw(item);}}>Отозвать согласие</button>}
    </div>)}
    {page?.next&&<button className="btn" disabled={busy} onClick={()=>load(page.next)}>Следующая страница</button>}
    {preview&&<div className="card" role="group" aria-label="Подтверждение предложения">
      <h4>Актуальные условия приглашения</h4>{terms(preview)}
      <p>Подтверждаете публикацию этих условий клиенту и показанный расчёт вознаграждения?</p>
      <button className="btn" disabled={busy||!preview.compensation||!preview.digest||Date.parse(preview.expiresAt)<=now} onClick={confirm}>Подтвердить публикацию</button>
      <button className="btn" disabled={busy} onClick={()=>setPreview(null)}>Назад</button>
    </div>}
    {withdraw&&<div className="card" role="group" aria-label="Подтверждение отзыва">
      <p>Отозвать своё согласие на эту редакцию? Это не отменяет назначенную заявку.</p>
      <button className="btn" disabled={busy} onClick={revoke}>Подтвердить отзыв</button>
      <button className="btn" disabled={busy} onClick={()=>setWithdraw(null)}>Назад</button>
    </div>}
  </section>;
}
