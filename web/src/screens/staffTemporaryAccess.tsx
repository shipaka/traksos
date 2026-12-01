import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
import {useMe} from '../ui.tsx';

const capability='external_cost_alert_summary_read';
const capLabel='Количество предупреждений в разрешённой области';
type Page<T>={items:T[];nextCursor:string|null};
type Scope={id:string;accountingKey:string;serviceKey:string;currency:string};
type Person={id:string;name:string|null};
type Options={status:'available'|'unavailable';scopes:Scope[];staff:Person[]};
type Issued={id:string;scopeId:string;subjectId:string;issuedAt:string;expiresAt:string;endedAt:string|null;endKind:string|null;
  state:'issued'|'expired'|'ended';reason:string};
type Mine={id:string;capability:string;expiresAt:string};
type Summary={coverage:'authorized_scope_only';counts:{open:string;acknowledged:string;resolved:string};financialDetailsIncluded:false};
type Issue={scopeId:string;subjectId:string;requestKey:string;capability:typeof capability;durationSeconds:number;reason:string};
const states={issued:'Выдано (проверяется при использовании)',expired:'Истёк срок',ended:'Прекращено'};
const endings:Record<string,string>={revoked:'Отозвано владельцем',account_changed:'Изменился аккаунт',scope_changed:'Изменилась область',issuer_grant_changed:'Изменились права руководителя'};
const format=(s:string)=>new Date(s).toLocaleString('ru-RU');
const pagePath=(base:string,after?:string)=>base+'?limit=30'+(after?'&after='+encodeURIComponent(after):'');
function errorText(e:unknown){return e instanceof Error?e.message:'Запрос не выполнен.';}

/** Each operation is bound to the mounted identity and bearer token.
 * The cleanup also invalidates requests started before a visibility/session
 * change. No localStorage, offline replay, auto mutation or shared cache.
 */
function useAccessGate(role:'admin'|'moderator',clear:()=>void){
  const {me}=useMe();
  const identity=me?.roles.includes(role)?me.id:null;
  const [available,setAvailable]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const generation=useRef(0),pending=useRef(false),owner=useRef<string|null>(null),identityRef=useRef(identity);
  const clearRef=useRef(clear);clearRef.current=clear;identityRef.current=identity;
  function reset(){
    generation.current++;pending.current=false;owner.current=null;
    setAvailable(false);setBusy(false);setError('');clearRef.current();
  }
  async function run<T,>(fn:()=>Promise<T>,apply:(v:T)=>void,failed?:()=>void){
    const token=getToken(),who=identityRef.current;
    if(!who||!token||pending.current)return;
    owner.current=token;const id=++generation.current;pending.current=true;setBusy(true);setError('');
    try{const value=await fn();if(id===generation.current&&token===getToken()&&who===identityRef.current)apply(value);}
    catch(e){if(id===generation.current&&token===getToken()&&who===identityRef.current){failed?.();setError(errorText(e));}}
    finally{if(id===generation.current){pending.current=false;setBusy(false);}}
  }
  function probe(){void run(()=>get<{available:boolean}>('/api/staff/temporary-access/availability'),r=>setAvailable(r.available===true));}
  useLayoutEffect(()=>{
    reset();if(identity)probe();
    const changed=()=>reset();
    const visibility=()=>{reset();if(document.visibilityState==='visible'&&identity)probe();};
    window.addEventListener('traksos-auth-external-change',changed);
    window.addEventListener('traksos-auth-expired',changed);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{generation.current++;pending.current=false;owner.current=null;
      window.removeEventListener('traksos-auth-external-change',changed);
      window.removeEventListener('traksos-auth-expired',changed);
      document.removeEventListener('visibilitychange',visibility);};
  },[identity,role]);
  const current=!!identity&&owner.current!==null&&owner.current===getToken();
  return {available:current&&available,busy:current&&busy,error:current?error:'',setError,run,current};
}

export function AdminTemporaryStaffAccess(){
  const [open,setOpen]=useState(false),[options,setOptions]=useState<Options|null>(null),[page,setPage]=useState<Page<Issued>|null>(null);
  const [scope,setScope]=useState(''),[subject,setSubject]=useState(''),[hours,setHours]=useState('24'),[reason,setReason]=useState('');
  const [retry,setRetry]=useState<Issue|null>(null),[revoke,setRevoke]=useState<string|null>(null),[revokeReason,setRevokeReason]=useState('');
  const [message,setMessage]=useState('');
  const gate=useAccessGate('admin',()=>{
    setOpen(false);setOptions(null);setPage(null);setScope('');setSubject('');setHours('24');setReason('');
    setRetry(null);setRevoke(null);setRevokeReason('');setMessage('');
  });
  const base='/api/admin/staff-temporary';
  function load(after?:string){
    setPage(null);setRevoke(null);setRevokeReason('');
    void gate.run(()=>get<Page<Issued>>(pagePath(base+'/issued',after)),setPage);
  }
  function begin(){
    setOpen(true);setMessage('');
    void gate.run(async()=>({options:await get<Options>(base+'/options'),page:await get<Page<Issued>>(pagePath(base+'/issued'))}),
      r=>{setOptions(r.options);setPage(r.page);});
  }
  function issue(){
    if(!gate.current||gate.busy)return;
    let input=retry;
    if(!input){
      const seconds=Number(hours)*3600;
      if(!scope||!subject||!/^\d+$/.test(hours)||!Number.isSafeInteger(seconds)||seconds<3600||seconds>2592000||
        reason.trim().length<10||reason.trim().length>500){gate.setError('Выберите область, сотрудника, срок 1–720 часов и причину.');return;}
      if(!globalThis.crypto?.randomUUID){gate.setError('Для выдачи требуется защищённое соединение с поддержкой уникальных ключей.');return;}
      if(!window.confirm('Выдать только право просмотра количества предупреждений на указанный срок?'))return;
      input={scopeId:scope,subjectId:subject,requestKey:crypto.randomUUID(),capability,durationSeconds:seconds,reason:reason.trim()};
      setRetry(input);
    }else if(!window.confirm('Повторить именно исходный запрос без продления срока?'))return;
    const exact=input;
    setMessage('');setPage(null);
    void gate.run(()=>post(base+'/issue',exact),()=>{
      setRetry(null);setReason('');setMessage('Выдача подтверждена сервером. Обновите журнал.');
    },()=>setMessage('Выдача не подтверждена. Сверьте журнал; повтор с тем же ключом не продлевает срок.'));
  }
  function revokeGrant(){
    if(!gate.current||!revoke||revokeReason.trim().length<10||!window.confirm('Отозвать полномочие без возможности восстановления?'))return;
    const id=revoke;setMessage('');setPage(null);
    void gate.run(()=>post(base+'/'+id+'/revoke',{reason:revokeReason.trim()}),()=>{
      setRevoke(null);setRevokeReason('');setMessage('Отзыв подтверждён сервером. Обновите журнал.');
    },()=>{setRevoke(null);setRevokeReason('');setMessage('Отзыв не подтверждён. Сверьте журнал перед повтором.');});
  }
  if(!gate.available)return null;
  return <section className="card stack">
    <h3>Временные полномочия сотрудников</h3>
    <div className="note">Только ограниченная сводка. Не создаёт роли, не открывает суммы, счета, платежи и настройки.</div>
    {!open?<button type="button" className="btn ghost" onClick={begin}>Открыть управление</button>:<>
      <button type="button" className="btn ghost" disabled={gate.busy||!!retry} onClick={begin}>Обновить список сотрудников и областей</button>
      {options?.status==='unavailable'&&<div className="note">Список недоступен целиком; выдача отключена.</div>}
      {options?.status==='available'&&<fieldset className="stack" disabled={gate.busy||!!retry} style={{border:0,padding:0,margin:0,minWidth:0}}>
        <label className="stack"><span className="label">Учётная область</span><select className="field" value={scope} onChange={e=>setScope(e.target.value)}>
          <option value="">Выберите</option>{options.scopes.map(s=><option key={s.id} value={s.id}>{s.accountingKey} · {s.serviceKey} · {s.currency}</option>)}
        </select></label>
        <label className="stack"><span className="label">Сотрудник с действующим доступом</span><select className="field" value={subject} onChange={e=>setSubject(e.target.value)}>
          <option value="">Выберите</option>{options.staff.map(p=><option key={p.id} value={p.id}>{p.name||'Модератор'} · {p.id.slice(0,8)}</option>)}
        </select></label>
        <div className="note">{capLabel}</div>
        <label className="stack"><span className="label">Срок, часы (1–720)</span><input className="field" type="number" min={1} max={720} step={1} value={hours} onChange={e=>setHours(e.target.value)}/></label>
        <label className="stack"><span className="label">Причина (10–500 символов)</span><textarea className="field" rows={2} maxLength={500} value={reason} onChange={e=>setReason(e.target.value)}/></label>
      </fieldset>}
      {options?.status==='available'&&<button type="button" className="btn" disabled={gate.busy||(!retry&&(!scope||!subject||reason.trim().length<10))} onClick={issue}>
        {retry?'Повторить исходный запрос':'Выдать временное полномочие'}
      </button>}
      {retry&&<button type="button" className="btn ghost" disabled={gate.busy} onClick={()=>{setRetry(null);setPage(null);setMessage('Повтор отменён. Обновите журнал перед новой выдачей.');setOptions(null);}}>Отменить повтор</button>}
      {message&&<div className="note" role="status">{message}</div>}
      {gate.error&&<div className="banner warn" role="alert">{gate.error}</div>}
      <b>Журнал выданных полномочий</b>
      <button type="button" className="btn ghost" disabled={gate.busy} onClick={()=>load()}>Обновить журнал</button>
      {page?.items.length===0&&<div className="note">Записей нет.</div>}
      {page?.items.map(g=><div key={g.id} className="card stack">
        <b>{options?.staff.find(p=>p.id===g.subjectId)?.name||'Сотрудник'} · {g.subjectId.slice(0,8)}</b>
        <div className="note">{options?.scopes.find(s=>s.id===g.scopeId)?.serviceKey??'Область '+g.scopeId.slice(0,8)} · {states[g.state]}</div>
        <div>Выдано: {format(g.issuedAt)} · до {format(g.expiresAt)}</div>
        <div className="note">{g.reason}</div>
        {g.endedAt&&<div className="note">{endings[g.endKind??'']??'Прекращено'} · {format(g.endedAt)}</div>}
        {g.state==='issued'&&revoke!==g.id&&<button type="button" className="btn ghost" disabled={gate.busy||!!retry} onClick={()=>{setRevoke(g.id);setRevokeReason('');}}>Отозвать</button>}
        {revoke===g.id&&<fieldset className="stack" disabled={gate.busy} style={{border:0,padding:0,margin:0}}>
          <label className="stack"><span className="label">Причина отзыва</span><textarea className="field" value={revokeReason} maxLength={500} onChange={e=>setRevokeReason(e.target.value)}/></label>
          <button type="button" className="btn" disabled={revokeReason.trim().length<10} onClick={revokeGrant}>Подтвердить отзыв</button>
          <button type="button" className="btn ghost" onClick={()=>{setRevoke(null);setRevokeReason('');}}>Отмена</button>
        </fieldset>}
      </div>)}
      {page?.nextCursor&&<button type="button" className="btn ghost" disabled={gate.busy} onClick={()=>load(page.nextCursor!)}>Следующая страница</button>}
      <button type="button" className="btn ghost" disabled={gate.busy||!!retry} onClick={()=>{setOpen(false);setPage(null);setOptions(null);setMessage('');setScope('');setSubject('');setReason('');setRevoke(null);setRevokeReason('');}}>Закрыть</button>
    </>}
  </section>;
}

export function ModeratorTemporaryStaffAccess(){
  const [open,setOpen]=useState(false),[page,setPage]=useState<Page<Mine>|null>(null);
  const [result,setResult]=useState<{id:string;data:Summary;expiresAt:string}|null>(null);
  const gate=useAccessGate('moderator',()=>{setOpen(false);setPage(null);setResult(null);});
  const base='/api/staff/temporary-access';
  useEffect(()=>{
    if(!result)return;
    // A read is a snapshot, not continuing permission. Hide it on expiry
    // or after 10 seconds; next explicit read requires server authorization.
    const ms=Math.max(0,Math.min(10000,Date.parse(result.expiresAt)-Date.now()));
    const timer=window.setTimeout(()=>setResult(null),Number.isFinite(ms)?ms:0);
    return ()=>window.clearTimeout(timer);
  },[result]);
  function load(after?:string){
    setOpen(true);setPage(null);setResult(null);
    void gate.run(()=>get<Page<Mine>>(pagePath(base+'/mine',after)),setPage);
  }
  function read(g:Mine){
    setResult(null);
    void gate.run(()=>get<Summary>(base+'/'+g.id+'/summary'),r=>{
      if(r.coverage==='authorized_scope_only'&&r.financialDetailsIncluded===false&&Date.parse(g.expiresAt)>Date.now())
        setResult({id:g.id,data:r,expiresAt:g.expiresAt});
    },()=>setPage(null));
  }
  if(!gate.available)return null;
  return <section className="card stack">
    <b>Временные рабочие разрешения</b>
    <div className="note">Только лично назначенный доступ. Финансовые суммы, документы и платежи недоступны.</div>
    {!open?<button type="button" className="btn ghost" onClick={()=>load()}>Проверить разрешения</button>:<>
      <button type="button" className="btn ghost" disabled={gate.busy} onClick={()=>load()}>Обновить</button>
      {gate.error&&<div className="banner warn" role="alert">{gate.error}</div>}
      {page?.items.length===0&&<div className="note">Действующих разрешений нет.</div>}
      {page?.items.map(g=><div key={g.id} className="stack">
        <b>{capLabel} · {g.id.slice(0,8)}</b>
        <div className="note">До {format(g.expiresAt)}. При каждом запросе права проверяются сервером.</div>
        <button type="button" className="btn ghost" disabled={gate.busy} onClick={()=>read(g)}>Посмотреть сводку</button>
        {result?.id===g.id&&Date.parse(result.expiresAt)>Date.now()&&<div className="stack" role="status">
          <div className="sum"><span>Открыто</span><b>{result.data.counts.open}</b></div>
          <div className="sum"><span>Принято</span><b>{result.data.counts.acknowledged}</b></div>
          <div className="sum"><span>Закрыто</span><b>{result.data.counts.resolved}</b></div>
          <div className="note">Снимок на момент запроса, автоматически скрывается.</div>
        </div>}
      </div>)}
      {page?.nextCursor&&<button type="button" className="btn ghost" disabled={gate.busy} onClick={()=>load(page.nextCursor!)}>Следующая страница</button>}
      <button type="button" className="btn ghost" disabled={gate.busy} onClick={()=>{setOpen(false);setPage(null);setResult(null);}}>Закрыть</button>
    </>}
  </section>;
}
