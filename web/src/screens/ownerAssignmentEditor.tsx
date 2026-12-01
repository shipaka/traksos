import {OwnerDisputeRoutingCard} from './ownerDisputeRoutingCard.tsx';
import {useLayoutEffect,useRef,useState} from 'react';
import {ApiError,get,getToken,post} from '../api.ts';
import {useMe} from '../ui.tsx';
import {decodeStaffCapability} from './ownerStaffQueueView.ts';
import {decodeAssignment,decodeAssignmentReceipt,decodeStaffPicker,matchesAssignment,type Assignment,type AssignmentInput,type StaffPicker} from './ownerAssignmentView.ts';

const base='/api/admin/owner-attention/disputes';
const capability='/api/mod/owner-attention/disputes/capability';
const date=(v:string)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
function requestId(){
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  const h=Array.from(b,n=>n.toString(16).padStart(2,'0')).join('');
  return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}
export function OwnerAssignmentEditor({caseId}:{caseId:string}){
  const {me,mode}=useMe(),token=getToken();
  if(!me||mode!=='admin'||!me.roles.includes('admin')||!token)return null;
  return <><Editor key={me.id+':'+token+':'+caseId} actorId={me.id} token={token} caseId={caseId}/><OwnerDisputeRoutingCard key={'routing:'+me.id+':'+token+':'+caseId} token={token} caseId={caseId}/></>;
}
function Editor({actorId,token,caseId}:{actorId:string;token:string;caseId:string}){
  const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [data,setData]=useState<Assignment|null>(null),[staff,setStaff]=useState<StaffPicker|null>(null);
  const [choice,setChoice]=useState(''),[confirmed,setConfirmed]=useState(false),[pending,setPending]=useState<AssignmentInput|null>(null);
  const saved=useRef<AssignmentInput|null>(null),epoch=useRef(0),mounted=useRef(false),flight=useRef(false);
  const remember=(p:AssignmentInput|null)=>{saved.current=p;setPending(p);};
  const current=(n:number)=>mounted.current&&epoch.current===n&&getToken()===token&&document.visibilityState==='visible';
  const path=base+'/'+caseId+'/assignment';
  useLayoutEffect(()=>{
    mounted.current=true;
    function invalidate(){
      ++epoch.current;flight.current=false;setEnabled(false);setBusy(false);setMessage('');setData(null);setStaff(null);setChoice('');setConfirmed(false);
    }
    function auth(){invalidate();remember(null);}
    function check(){
      invalidate();const n=epoch.current;if(!current(n))return;
      void get<unknown>(capability).then(v=>{const c=decodeStaffCapability(v);if(current(n))setEnabled(c.enabled&&c.admin);}).catch(()=>{});
    }
    check();document.addEventListener('visibilitychange',check);
    for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.addEventListener(e,auth);
    return ()=>{mounted.current=false;++epoch.current;flight.current=false;document.removeEventListener('visibilitychange',check);
      for(const e of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])window.removeEventListener(e,auth);};
  },[token,caseId,actorId]);
  async function load(){
    const n=epoch.current;if(!enabled||flight.current||!current(n))return;
    flight.current=true;setBusy(true);setData(null);setStaff(null);setConfirmed(false);setMessage('');
    try{
      const cap=decodeStaffCapability(await get<unknown>(capability));if(!current(n))return;
      if(!cap.enabled||!cap.admin){setEnabled(false);return;}
      const d=decodeAssignment(await get<unknown>(path),caseId);if(!current(n))return;
      const picker=decodeStaffPicker(await get<unknown>(base+'/assignees'));if(!current(n))return;
      setData(d);setStaff(picker);setChoice(d.recordedAssigneeId??'');
      if(saved.current&&d.history.some(r=>matchesAssignment(r,saved.current!,actorId))){remember(null);setMessage('Назначение найдено в истории.');}
    }catch{if(current(n))setMessage('Не удалось получить назначения. Повторите загрузку.');}
    finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  async function submit(retry=false){
    const n=epoch.current;if(!enabled||flight.current||!current(n))return;
    let p=saved.current;
    if(!retry){
      if(p||!data||!staff||data.status!=='open'||!confirmed||choice===(data.recordedAssigneeId??'')||
        (choice!==''&&!staff.items.some(x=>x.id===choice)))return;
      try{p={requestId:requestId(),generation:data.generation,expectedLastAssignmentId:data.latestAssignmentId,assigneeId:choice||null};}
      catch{setMessage('Не удалось подготовить назначение.');return;}
      remember(p);
    }
    if(!p)return;
    const sent=p;
    flight.current=true;setBusy(true);setData(null);setStaff(null);setConfirmed(false);setMessage('');
    try{
      const raw=await post<unknown>(path,sent);if(!current(n))return;
      decodeAssignmentReceipt(raw,caseId,sent,actorId);remember(null);setMessage('Назначение записано. Обновите карточку.');
    }catch(e){
      if(!current(n))return;
      if(e instanceof ApiError&&e.status===409&&['assignment_source_changed','assignment_changed','assignment_ineligible','assignment_unchanged'].includes(e.code)){
        remember(null);setMessage('Назначение или исходное дело изменилось. Обновите данные.');
      }else setMessage('Результат не подтверждён. Проверьте историю или повторите только тот же запрос.');
    }finally{if(current(n)){flight.current=false;setBusy(false);}}
  }
  if(!enabled||getToken()!==token)return null;
  const name=(id:string|null)=>id?(staff?.items.find(s=>s.id===id)?.name||id):'Общая очередь администраторов';
  return <section className="card stack" aria-label="Ответственный за спор">
    <b>Ответственный за спор</b>
    <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void load()}>{data?'Обновить назначения':'Загрузить назначения'}</button>
    {message&&<p role="status">{message}</p>}
    {pending&&<div className="stack"><p className="note">Незавершённый запрос. Не создавайте новое назначение. После перезагрузки проверьте историю вручную.</p>
      <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void submit(true)}>Повторить тот же запрос</button></div>}
    {data&&staff&&<>
      <span className="note">Текущий ответственный: {data.status==='resolved'?'Спор завершён':name(data.effectiveAssigneeId)}</span>
      {data.recordedAssigneeId!==data.effectiveAssigneeId&&data.status==='open'&&<span className="note">Записанный сотрудник сейчас недоступен: {name(data.recordedAssigneeId)}</span>}
      {staff.truncated&&<p className="note">Показана первая часть списка сотрудников.</p>}
      {data.status==='open'&&!pending&&<>
        <label className="stack">Назначить сотрудника<select className="field" disabled={busy} value={choice} onChange={e=>{setChoice(e.target.value);setConfirmed(false);}}>
          <option value="">Общая очередь администраторов</option>
          {choice&&!staff.items.some(s=>s.id===choice)&&<option value={choice} disabled>{name(choice)} (вне доступного списка)</option>}
          {staff.items.map(s=><option key={s.id} value={s.id}>{s.name||s.id} · {s.roles.map(r=>r==='admin'?'администратор':'модератор').join(', ')}</option>)}
        </select></label>
        <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> Подтверждаю изменение ответственного.</label>
        <button className="btn small" type="button" disabled={busy||!confirmed||choice===(data.recordedAssigneeId??'')||(choice!==''&&!staff.items.some(s=>s.id===choice))} onClick={()=>void submit()}>Сохранить назначение</button>
      </>}
      <details><summary>История назначений ({data.history.length}{data.historyTruncated?'+':''})</summary>
        {data.history.map(r=><div className="stack" key={r.id}><b>{name(r.assigneeId)}</b><span className="note">{date(r.createdAt)} · {r.generation===data.generation?'Текущий цикл':'Предыдущий цикл'}</span><span className="note" style={{overflowWrap:'anywhere'}}>Назначил: {name(r.actorId)}</span></div>)}
      </details>
      <span className="note">Назначение не меняет права доступа и не закрывает спор.</span>
    </>}
  </section>;
}
