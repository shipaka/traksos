import {useEffect,useRef,useState} from 'react';
import {api,getToken} from '../api.ts';
import {decodeOwnShare,decodeSharedReports,labelObservation,type OwnShare,type SharedReport} from '../roadConnectivitySharingView.ts';
type Props={orderId:string;accountId:string;recipient:boolean};
export function RoadConnectivitySharing(p:Props){
  return <Bound key={p.accountId+':'+p.orderId+':'+p.recipient} {...p}/>;
}
function Bound({orderId,recipient}:Props){
  const path='/api/orders/'+orderId+'/road-connectivity';
  const token=useRef(getToken());
  const live=useRef(false),revoked=useRef(false),serial=useRef(0),lock=useRef(false);
  const ctl=useRef<AbortController|null>(null);
  const [own,setOwn]=useState<OwnShare|null>(null);
  const [reports,setReports]=useState<SharedReport[]|null>(null);
  const [available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const current=()=>live.current&&!revoked.current&&!!token.current&&token.current===getToken()&&!document.hidden;
  function clear(){serial.current++;ctl.current?.abort();setOwn(null);setReports(null);setAvailable(false);}
  async function load(){
    if(!current()||lock.current)return;
    const epoch=++serial.current;
    ctl.current?.abort();const a=new AbortController();ctl.current=a;
    setOwn(null);setReports(null);setAvailable(false);
    try{
      const data=await api('GET',path+(recipient?'/performer':'/sharing'),undefined,{signal:a.signal});
      if(!current()||serial.current!==epoch||a.signal.aborted)return;
      if(recipient){
        const v=decodeSharedReports(data);if(v===null)return;setReports(v);
      }else{
        const v=decodeOwnShare(data);if(!v)return;setOwn(v.latest);
      }
      setAvailable(true);
    }catch{/* Absent capability or revoked rights: hide the section. */}
  }
  useEffect(()=>{
    live.current=true;
    const change=()=>{revoked.current=true;clear();};
    const visibility=()=>{if(document.hidden)clear();else void load();};
    const refresh=()=>void load();
    window.addEventListener('traksos-auth-session-change',change);
    window.addEventListener('online',refresh);
    document.addEventListener('visibilitychange',visibility);
    // Bounded foreground refresh; no background writes, no external push.
    const interval=window.setInterval(refresh,20000);
    void load();
    return()=>{live.current=false;serial.current++;ctl.current?.abort();window.clearInterval(interval);
      window.removeEventListener('traksos-auth-session-change',change);window.removeEventListener('online',refresh);
      document.removeEventListener('visibilitychange',visibility);};
  },[path,recipient]);
  async function decide(action:'grant'|'revoke'){
    if(!current()||lock.current||!own||(action==='grant'&&(!own.canGrant||!own.target)))return;
    if(!window.confirm(action==='grant'?'Передать эту отметку текущему назначенному исполнителю?':'Отозвать доступ к этой отметке?'))return;
    if(!current()||lock.current)return;
    lock.current=true;setBusy(true);setError('');
    const epoch=++serial.current;ctl.current?.abort();
    const a=new AbortController();ctl.current=a;
    try{
      const raw=await api('POST',path+'/sharing/'+own.id,action==='grant'?{action,performerId:own.target}:{action},{signal:a.signal});
      if(!current()||serial.current!==epoch)return;
      if(!raw||raw.id!==own.id||raw.shared!==(action==='grant'))throw new Error('Unknown response');
    }catch{if(current()&&serial.current===epoch)setError('Результат не подтверждён. Проверяем состояние на сервере.');}
    finally{lock.current=false;if(live.current){setBusy(false);if(current())void load();}}
  }
  if(!available||!current())return null;
  if(recipient){
    if(!reports?.length)return null;
    return <section className="card stack" aria-label="Отметки клиента о связи">
      <b>Связь в районе поломки</b>
      {reports.map((n,i)=><div key={i}><b>{labelObservation(n.observation)}</b> · {new Date(n.observedAt).toLocaleString('ru-RU')}</div>)}
      <div className="sub">Отметки со слов пользователя, не проверка покрытия и не гарантия доставки. Обмен сообщениями может задерживаться.</div>
    </section>;
  }
  if(!own||(!own.canGrant&&!own.shared))return null;
  return <section className="card stack" aria-label="Передача отметки о связи">
    <b>Предупредить назначенного исполнителя</b>
    <div>{labelObservation(own.observation)} · {new Date(own.observedAt).toLocaleString('ru-RU')}</div>
    <div className="sub">Передаётся только отметка и время. Разрешение не переносится новому исполнителю.</div>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void decide(own.shared?'revoke':'grant')}>
      {own.shared?'Отозвать доступ':'Передать отметку'}</button>
    {error&&<div role="status">{error}</div>}
  </section>;
}
