import {useLayoutEffect,useRef,useState} from 'react';
import {get,post,getToken,onEvent} from '../api.ts';
import {decodeGrantPreview,grantManagementPath,grantIssueBody,grantRevokePath,validGrantIssueReceipt,validGrantRevokeReceipt,grantNotificationStatus,
  type GrantTarget,type GrantPreview} from './fleetDefectDeadlineGrantManagementView.ts';
type Props={target:GrantTarget;isCurrent:()=>boolean;beginRead:()=>()=>void};
const events=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
export function FleetDefectDeadlineGrantManagementPanel(p:Props){
  return <Panel key={JSON.stringify([p.target.organizationId,p.target.membershipId,p.target.audience])} {...p}/>;
}
function Panel(p:Props){
  const token=useRef(getToken()),live=useRef(false),retired=useRef(false),seq=useRef(0),lock=useRef(false);
  const latest=useRef(p);latest.current=p;
  const [preview,setPreview]=useState<GrantPreview|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const current=()=>live.current&&!retired.current&&!!token.current&&token.current===getToken()&&
    latest.current.isCurrent()&&document.visibilityState!=='hidden';
  useLayoutEffect(()=>{
    live.current=true;
    const invalidate=()=>{retired.current=true;seq.current++;setPreview(null);setBusy(false);};
    const off=onEvent(e=>{if(e.type==='fleet_staff')invalidate();});
    const visibility=()=>{if(document.visibilityState==='hidden')invalidate();};
    for(const e of events)window.addEventListener(e,invalidate);
    document.addEventListener('visibilitychange',visibility);
    return()=>{live.current=false;seq.current++;off();for(const e of events)window.removeEventListener(e,invalidate);
      document.removeEventListener('visibilitychange',visibility);};
  },[]);
  const read=async()=>{
    if(!current()||lock.current)return;
    const n=++seq.current;lock.current=true;setBusy(true);setPreview(null);setMessage('');
    const finish=p.beginRead();
    try{
      const data=decodeGrantPreview(await get<unknown>(grantManagementPath(p.target)),p.target);
      if(!current()||n!==seq.current)return;
      if(!data)throw Error('invalid_grant_preview');setPreview(data);
    }catch{if(current()&&n===seq.current)setMessage('Не удалось получить разрешение. Обновите сведения.');}
    finally{finish();lock.current=false;if(current()&&n===seq.current)setBusy(false);}
  };
  const change=async(kind:'issue'|'revoke')=>{
    if(!current()||lock.current||!preview)return;
    const prior=preview;
    if(kind==='issue'&&(!prior.complete||!prior.vehicleCount))return;
    if(kind==='revoke'&&!prior.grantId)return;
    if(!confirm(kind==='issue'?'Разрешить просмотр неисправностей всех перечисленных машин?':'Отозвать именно это разрешение на просмотр?'))return;
    if(!current()||lock.current)return;
    const n=++seq.current;lock.current=true;setBusy(true);setPreview(null);setMessage('');
    const finish=p.beginRead();
    try{
      const raw=kind==='issue'?await post(grantManagementPath(p.target),grantIssueBody(prior)):
        await post(grantRevokePath(prior),{});
      if(!current()||n!==seq.current)return;
      if(!(kind==='issue'?validGrantIssueReceipt(raw,prior):validGrantRevokeReceipt(raw,prior)))throw Error('invalid_grant_receipt');
      setMessage(grantNotificationStatus(raw)==='unconfirmed'?'Изменение принято. Оповещение не подтверждено; доступ проверяется сервером. Запросите актуальное состояние.':'Изменение принято. Запросите актуальное состояние.');
    }catch{if(current()&&n===seq.current)setMessage('Результат не подтверждён. Сначала проверьте актуальное состояние; не повторяйте действие вслепую.');}
    finally{finish();lock.current=false;if(current()&&n===seq.current)setBusy(false);}
  };
  if(retired.current||token.current!==getToken()||!p.isCurrent()||document.visibilityState==='hidden')return null;
  return <section className="card stack" aria-label="Разрешение на просмотр неисправностей">
    <h3>Доступ к неисправностям</h3>
    <p className="note">Отдельное разрешение только на чтение. Не даёт права менять записи, выполнять ремонт или просматривать финансы.</p>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void read()}>Проверить разрешение</button>
    {busy&&<span role="status">Запрос выполняется…</span>}
    {message&&<p role="status">{message}</p>}
    {preview&&<>
      <b>{preview.state==='active'?'Разрешение действует':preview.state==='stale'?'Состав техники изменился — разрешение недействительно':'Разрешение не выдано'}</b>
      <span>Текущий состав: {preview.vehicleCount} машин</span>
      {!preview.complete?<p className="note">Слишком много машин для полного предварительного просмотра. Выдача недоступна.</p>:
        preview.vehicles.map(v=><div className="row" key={v.vehicleId}>{v.label}</div>)}
      <button className="btn" type="button" disabled={busy||!preview.complete||!preview.vehicleCount}
        onClick={()=>void change('issue')}>{preview.grantId?'Выдать новое разрешение':'Выдать разрешение'}</button>
      {preview.grantId&&<button className="btn ghost" type="button" disabled={busy}
        onClick={()=>void change('revoke')}>Отозвать разрешение</button>}
    </>}
  </section>;
}
