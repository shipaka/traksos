import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken,post} from '../api.ts';
type Scope={accountingKey:string;serviceKey:string;currency:string};
type State='open'|'acknowledged'|'resolved'|'all';
type Action='assign'|'acknowledge'|'resolve'|'reopen';
type Item={id:string;state:Exclude<State,'all'>;revision:number;responsibleId:string|null;
  assignment:'unassigned'|'active'|'access_revoked';baselineStart:string;baselineEnd:string;currentStart:string;currentEnd:string;
  observation:{kind:string;currency:string;baselineMinor:string;currentMinor:string;deltaMinor:string}};
type Page={items:Item[];nextCursor:string|null;canManage:boolean};
type Person={id:string;name:string|null};
const states={all:'Все',open:'Открытые',acknowledged:'Принятые',resolved:'Закрытые'};
const actions={assign:'Назначить',acknowledge:'Принять в работу',resolve:'Закрыть',reopen:'Открыть повторно'};
const money=(s:string,currency:string)=>{
  if(currency!=='RUB')return s+' '+currency+' (мин. ед.)';
  const sign=s.startsWith('-')?'−':'',digits=s.replace(/^-/,'').padStart(3,'0');
  return sign+digits.slice(0,-2).replace(/\B(?=(\d{3})+(?!\d))/g,'\u00a0')+','+digits.slice(-2)+' ₽';
};
export function AdminExternalAlerts({scope}:{scope:Scope}){
  const [opened,setOpened]=useState(false),[filter,setFilter]=useState<State>('open'),[page,setPage]=useState<Page|null>(null);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const [editing,setEditing]=useState<{item:Item;action:Action}|null>(null),[reason,setReason]=useState('');
  const [people,setPeople]=useState<Person[]>([]),[responsible,setResponsible]=useState('');
  const seq=useRef(0),pending=useRef(false),owner=useRef<string|null>(null);
  function reset(){
    seq.current++;pending.current=false;owner.current=null;
    setOpened(false);setPage(null);setBusy(false);setMessage('');setError('');
    setEditing(null);setReason('');setPeople([]);setResponsible('');setFilter('open');
  }
  useLayoutEffect(()=>{
    window.addEventListener('traksos-auth-external-change',reset);window.addEventListener('traksos-auth-expired',reset);
    return ()=>{seq.current++;pending.current=false;window.removeEventListener('traksos-auth-external-change',reset);
      window.removeEventListener('traksos-auth-expired',reset);};
  },[]);
  const authorized=owner.current!==null&&owner.current===getToken();
  const params=()=>new URLSearchParams(scope);
  async function run<T,>(fn:()=>Promise<T>,apply:(v:T)=>void,onFailure?:()=>void){
    const token=getToken();
    if(pending.current||!token)return;
    owner.current=token;const id=++seq.current;pending.current=true;setBusy(true);setError('');setMessage('');
    try{const v=await fn();if(id===seq.current&&token===getToken())apply(v);}
    catch(e){if(id===seq.current&&token===getToken()){onFailure?.();setError(e instanceof Error?e.message:'Запрос не выполнен.');}}
    finally{if(id===seq.current){pending.current=false;setBusy(false);}}
  }
  function load(state:State,after?:string){
    setOpened(true);setPage(null);setEditing(null);setReason('');setPeople([]);setResponsible('');
    const q=params();q.set('state',state);if(after)q.set('after',after);
    void run(()=>get<Page>('/api/admin/external-costs/alerts?'+q.toString()),setPage);
  }
  function begin(item:Item,action:Action){
    setEditing({item,action});setReason('');setPeople([]);setResponsible('');setError('');setMessage('');
    if(action==='assign')void run(()=>get<{status:string;items:Person[]}>('/api/admin/external-costs/alert-assignees?'+params().toString()),
      r=>{setPeople(r.items);if(r.status!=='available')setError('Список ответственных недоступен.');});
  }
  function submit(){
    if(!editing||!authorized||!page?.canManage||reason.trim().length<10||reason.trim().length>500||
      (editing.action==='assign'&&!responsible))return;
    const {item,action}=editing;
    // Do not reuse a stale revision or automatically replay a command after
    // an uncertain response. Both success and failure require an explicit reread.
    const clear=()=>{setPage(null);setEditing(null);setPeople([]);setResponsible('');setReason('');};
    void run(()=>post('/api/admin/external-costs/alerts/'+item.id+'/action',{
      scope,expectedRevision:item.revision,action,reason:reason.trim(),...(action==='assign'?{responsibleId:responsible}:{})
    }),()=>{clear();setMessage('Действие сохранено. Обновите список.');},clear);
  }
  return <section className="stack">
    <b>Предупреждения · {scope.serviceKey}</b>
    <div className="note">История подтверждённых наблюдений. Закрытие означает решение ответственного, а не исправление проводок или автоматическую оплату.</div>
    {!opened?<button type="button" className="btn ghost" onClick={()=>load(filter)}>Открыть предупреждения</button>:<>
      <label className="stack"><span className="label">Статус</span><select className="field" disabled={busy} value={filter}
        onChange={e=>{const state=e.target.value as State;setFilter(state);load(state);}}>
        {(Object.keys(states) as State[]).map(s=><option key={s} value={s}>{states[s]}</option>)}
      </select></label>
      <button type="button" className="btn ghost" disabled={busy} onClick={()=>load(filter)}>Обновить список</button>
      {authorized&&busy&&<div role="status" className="note">Загрузка…</div>}
      {authorized&&message&&<div role="status" className="note">{message}</div>}
      {authorized&&error&&<div role="alert" className="banner warn">{error}</div>}
      {authorized&&page&&<>
        {!page.items.length&&<div className="note">Нет предупреждений с выбранным статусом.</div>}
        {!page.canManage&&<div className="note">Доступ только для чтения.</div>}
        {page.items.map(item=><div key={item.id} className="stack" style={{gap:4}}>
          <b>{item.observation.kind==='new_spend'?'Новые расходы':'Рост расходов выше порога'} · {states[item.state]}</b>
          <div className="note">{item.baselineStart} — {item.baselineEnd} / {item.currentStart} — {item.currentEnd} (UTC, конец исключён)</div>
          <div className="sum"><span>Предыдущий период</span><span>{money(item.observation.baselineMinor,scope.currency)}</span></div>
          <div className="sum"><span>Текущий период</span><span>{money(item.observation.currentMinor,scope.currency)}</span></div>
          <div className="sum"><span>Изменение</span><span>{money(item.observation.deltaMinor,scope.currency)}</span></div>
          <div className="note">{item.assignment==='active'?'Ответственный назначен':item.assignment==='access_revoked'?'У ответственного отозван доступ — требуется переназначение':'Ответственный не назначен'}</div>
          {page.canManage&&!editing&&<div className="stack">
            {(item.state==='resolved'?['reopen']:item.state==='open'?['assign','acknowledge','resolve']:['assign','resolve']).map(a=><button
              type="button" key={a} className="btn ghost small" disabled={busy} onClick={()=>begin(item,a as Action)}>{actions[a as Action]}</button>)}
          </div>}
          {editing?.item.id===item.id&&<fieldset disabled={busy} className="stack" style={{border:0,padding:0,margin:0,minWidth:0}}>
            <b>{actions[editing.action]}</b>
            {editing.action==='assign'&&<label className="stack"><span className="label">Ответственный с действующим доступом</span>
              <select className="field" value={responsible} onChange={e=>setResponsible(e.target.value)}>
                <option value="">Выберите</option>{people.map(p=><option key={p.id} value={p.id}>{p.name||'Администратор'} · {p.id.slice(0,8)}</option>)}
              </select></label>}
            <label className="stack"><span className="label">Причина (10–500 символов)</span><textarea className="field" value={reason} maxLength={500}
              onChange={e=>setReason(e.target.value)}/></label>
            <button type="button" className="btn" disabled={reason.trim().length<10||(editing.action==='assign'&&!responsible)} onClick={submit}>Подтвердить действие</button>
            <button type="button" className="btn ghost" onClick={()=>{setEditing(null);setPeople([]);setReason('');setResponsible('');}}>Отмена</button>
          </fieldset>}
        </div>)}
        {page.nextCursor&&<button type="button" className="btn ghost" disabled={busy||!!editing} onClick={()=>load(filter,page.nextCursor!)}>Следующая страница</button>}
      </>}
      <button type="button" className="btn ghost" disabled={busy} onClick={reset}>Закрыть предупреждения</button>
    </>}
  </section>;
}
