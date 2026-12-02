import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {buildObservationCommand,observationActions,verifyObservationAck,type Scope,type Detail,type Kind,type Draft,type SourceChoice,type Command} from './fleetReadinessObservationCommands.ts';
type Props={enabled:boolean;sessionKey:string;scope:Omit<Scope,'observationId'>;detail:Detail|null;
  allowed:readonly Kind[];choices:readonly SourceChoice[];isCurrent:()=>boolean;
  submit:(s:Scope,c:Command)=>Promise<unknown>;onSaved:(s:Scope,d:Detail)=>void};
const labels={recorded:'Зарегистрировать наблюдение',confirmed:'Подтвердить наблюдение',withdrawn:'Отозвать наблюдение'} as const;
const sourceLabels={inspection:'Осмотр',repair_record:'Ремонт',operator_observation:'Наблюдение оператора'} as const;
const identity=(p:Props)=>JSON.stringify([p.sessionKey,p.scope.organizationId,p.scope.vehicleId,p.detail?.scope.observationId??null,p.detail?.version??0]);
const draftFor=(kind:Kind):Draft=>({kind,from:'',to:'',state:'down',sourceType:'inspection',sourceRef:'',note:''});
export function FleetReadinessObservationForm(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken()||!observationActions(p.detail,p.allowed).length||
    (p.detail&&(p.detail.scope.organizationId!==p.scope.organizationId||p.detail.scope.vehicleId!==p.scope.vehicleId)))return null;
  return <Session key={identity(p)} {...p}/>;
}
function Session(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),revoked=useRef(false),locked=useRef(false);
  const pending=useRef<{scope:Scope;command:Command}|null>(null);
  const [draft,setDraft]=useState(()=>draftFor(observationActions(p.detail,p.allowed)[0]));
  const [hidden,setHidden]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[invalid,setInvalid]=useState(false),[saved,setSaved]=useState(false);
  const current=()=>alive.current&&!revoked.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&identity(latest.current)===initial.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{revoked.current=true;pending.current=null;setHidden(true);setDraft(draftFor('recorded'));};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;pending.current=null;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const update=(patch:Partial<Draft>)=>{if(!locked.current&&!pending.current&&!saved)setDraft(d=>({...d,...patch}));};
  const save=async()=>{
    if(!current()||locked.current||saved)return;
    const props=latest.current;
    let attempt=pending.current;
    if(!attempt){
      if(typeof crypto.randomUUID!=='function'){setInvalid(true);return;}
      const command=buildObservationCommand(props.detail,props.allowed,draft,props.choices,crypto.randomUUID(),Date.now());
      if(!command){setInvalid(true);return;}
      attempt={scope:{...props.scope,observationId:props.detail?.scope.observationId??crypto.randomUUID()},command};
      pending.current=attempt;
    }
    if(!observationActions(props.detail,props.allowed).includes(attempt.command.action.kind))return;
    if(attempt.command.action.kind==='recorded'){
      const o=attempt.command.action.observation;if(!props.choices.some(c=>c.id===o.sourceRef&&c.type===o.sourceType))return;
    }
    locked.current=true;setBusy(true);setInvalid(false);setUncertain(false);
    try{
      const raw=await props.submit(attempt.scope,attempt.command);if(!current())return;
      const d=verifyObservationAck(raw,attempt.scope,attempt.command);if(!d)throw Error('unverified_ack');
      pending.current=null;setSaved(true);latest.current.onSaved(attempt.scope,d);
    }catch{if(current())setUncertain(true);}
    finally{locked.current=false;if(current())setBusy(false);}
  };
  if(hidden||revoked.current||token.current!==getToken()||!p.isCurrent())return null;
  if(saved)return <p role="status">Изменение подтверждено сервером.</p>;
  const frozen=busy||uncertain,options=observationActions(p.detail,p.allowed);
  return <form className="card stack" onSubmit={e=>{e.preventDefault();void save();}}>
    <b>Наблюдение технического состояния</b>
    <label className="stack">Действие<select disabled={frozen} value={draft.kind} onChange={e=>{if(!pending.current)setDraft(draftFor(e.target.value as Kind));}}>
      {options.map(k=><option key={k} value={k}>{labels[k]}</option>)}</select></label>
    {draft.kind==='recorded'&&<>
      <label className="stack">Состояние<select disabled={frozen} value={draft.state} onChange={e=>update({state:e.target.value as Draft['state']})}><option value="down">Простой</option><option value="ready">Готовность</option></select></label>
      <label className="stack">Начало (МСК)<input type="datetime-local" disabled={frozen} value={draft.from} onChange={e=>update({from:e.target.value})}/></label>
      <label className="stack">Окончание (МСК)<input type="datetime-local" disabled={frozen} value={draft.to} onChange={e=>update({to:e.target.value})}/></label>
      <label className="stack">Источник<select disabled={frozen} value={draft.sourceType} onChange={e=>update({sourceType:e.target.value as Draft['sourceType'],sourceRef:''})}>
        {Object.entries(sourceLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label className="stack">Документ или запись<select disabled={frozen} value={draft.sourceRef} onChange={e=>update({sourceRef:e.target.value})}>
        <option value="">Выберите</option>{p.choices.filter(c=>c.type===draft.sourceType).map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
      <span className="note">Регистрируется только завершённый интервал. До подтверждения он не включается в показатель.</span>
    </>}
    {p.detail&&<span className="note">{p.detail.observation.state==='down'?'Простой':'Готовность'} · {new Date(p.detail.observation.fromMs).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} — {new Date(p.detail.observation.toMs).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} (МСК). {p.detail.observation.reason}</span>}
    <label className="stack">Основание<textarea disabled={frozen} maxLength={2000} value={draft.note} onChange={e=>update({note:e.target.value})}/></label>
    <span className="note">Не является допуском транспорта к эксплуатации.</span>
    {invalid&&<span role="alert">Проверьте интервал, источник и основание.</span>}
    {uncertain&&<span role="alert">Ответ не подтверждён. Повторите ту же отправку или проверьте историю перед созданием новой записи.</span>}
    <button className="btn" type="submit" disabled={busy||!options.includes(draft.kind)}>{busy?'Сохранение…':uncertain?'Повторить отправку':'Сохранить'}</button>
  </form>;
}
