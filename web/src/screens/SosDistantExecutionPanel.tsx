import {useEffect,useRef,useState} from 'react';
import {api,getToken} from '../api.ts';
import {decodeExecutionView,executionCopy,type ExecutionView} from './sosDistantExecutionView.ts';

interface Props {enabled:boolean;orderId:string;accountId:string;status:string}
/** Unmounted candidate. Explicit refresh only: no execution control. */
export function SosDistantExecutionPanel(p:Props){
  if(p.enabled!==true||p.status!=='no_performer'||!p.orderId||!p.accountId)return null;
  return <Bound key={p.accountId+':'+p.orderId} orderId={p.orderId}/>;
}
function Bound({orderId}:{orderId:string}){
  const token=useRef(getToken()),live=useRef(false),revoked=useRef(false);
  const request=useRef<AbortController|null>(null);
  const [view,setView]=useState<ExecutionView|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  const current=()=>live.current&&!revoked.current&&!!token.current&&getToken()===token.current&&!document.hidden;
  function clear(){
    request.current?.abort();request.current=null;
    setView(null);setBusy(false);setError(false);
  }
  useEffect(()=>{
    live.current=true;
    const session=()=>{revoked.current=true;clear();};
    const visibility=()=>{if(document.hidden)clear();};
    const offline=()=>clear();
    window.addEventListener('traksos-auth-session-change',session);
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('offline',offline);
    return ()=>{
      live.current=false;request.current?.abort();request.current=null;
      window.removeEventListener('traksos-auth-session-change',session);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('offline',offline);
    };
  },[orderId]);
  async function inspect(){
    if(!current()||request.current)return;
    const c=new AbortController();request.current=c;
    setView(null);setError(false);setBusy(true);
    try{
      const raw=await api('GET','/api/orders/'+encodeURIComponent(orderId)+'/distant-offers/readiness',
        undefined,{signal:c.signal});
      if(!current()||request.current!==c)return;
      const decoded=decodeExecutionView(raw);
      if(!decoded)throw Error('Invalid readiness response');
      setView(decoded);
    }catch{
      if(current()&&request.current===c)setError(true);
    }finally{
      if(request.current===c){request.current=null;if(current())setBusy(false);}
    }
  }
  if(revoked.current)return null;
  return <section className="card">
    <h3>Готовность дальней подачи</h3>
    <p>Проверка условий не назначает исполнителя и не создаёт платёж.</p>
    <button className="btn" disabled={busy} onClick={()=>void inspect()}>{busy?'Проверяем…':'Проверить условия'}</button>
    {error&&<p role="status">Не удалось проверить актуальные условия. Повторите запрос.</p>}
    {view&&<div role="status">
      <strong>{executionCopy[view.state].title}</strong>
      <p>{executionCopy[view.state].description}</p>
      <p>На момент проверки: {new Date(view.checkedAt).toLocaleString('ru-RU',{dateStyle:'short',timeStyle:'short'})} (местное время устройства).</p>
      <p>Доступность может измениться. Это не команда назначения.</p>
    </div>}
  </section>;
}
