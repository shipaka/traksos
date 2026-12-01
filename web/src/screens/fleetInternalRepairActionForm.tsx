import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import type {RepairScope,RepairSummary,VehicleScope} from './fleetInternalRepairView.ts';
import {actionLabels,repairActions,buildRepairCommand,verifyRepairAck,type Kind,type Draft,type Choices,type Command} from './fleetInternalRepairCommands.ts';
type Props={enabled:boolean;sessionKey:string;scope:VehicleScope;repair:RepairSummary|null;allowed:readonly Kind[];choices:Choices;
  isCurrent:()=>boolean;submit:(s:RepairScope,c:Command)=>Promise<unknown>;onSaved:(s:RepairScope)=>void};
const identity=(p:Props)=>JSON.stringify([p.sessionKey,p.scope,p.repair?.scope.repairId??null,p.repair?.version??0]);
const empty=(kind:Kind):Draft=>({kind,note:'',due:'',defectIds:[],finished:'',evidenceRef:'',labor:[],materials:[]});
export function FleetInternalRepairActionForm(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken()||!repairActions(p.repair,p.allowed).length||
    (p.repair&&(p.repair.scope.organizationId!==p.scope.organizationId||p.repair.scope.vehicleId!==p.scope.vehicleId)))return null;
  return <Session key={identity(p)} {...p}/>;
}
function Session(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),revoked=useRef(false),locked=useRef(false);
  const pending=useRef<{scope:RepairScope;command:Command}|null>(null);
  const [draft,setDraft]=useState(()=>empty(repairActions(p.repair,p.allowed)[0]));
  const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[hidden,setHidden]=useState(false),
    [invalid,setInvalid]=useState(false),[saved,setSaved]=useState(false);
  const current=()=>alive.current&&!revoked.current&&!!token.current&&token.current===getToken()&&latest.current.enabled&&
    latest.current.isCurrent()&&identity(latest.current)===initial.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{revoked.current=true;pending.current=null;setHidden(true);setDraft(empty('opened'));};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;pending.current=null;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const update=(v:Partial<Draft>)=>{if(!locked.current&&!pending.current&&!saved)setDraft(d=>({...d,...v}));};
  const save=async()=>{
    if(!current()||locked.current||saved)return;
    const props=latest.current;let attempt=pending.current;
    if(!attempt){
      if(typeof crypto.randomUUID!=='function'){setInvalid(true);return;}
      const command=buildRepairCommand(props.repair,props.allowed,draft,props.choices,crypto.randomUUID(),Date.now());
      if(!command){setInvalid(true);return;}
      attempt={scope:{...props.scope,repairId:props.repair?.scope.repairId??crypto.randomUUID()},command};pending.current=attempt;
    }
    if(!repairActions(props.repair,props.allowed).includes(attempt.command.action.kind))return;
    locked.current=true;setBusy(true);setInvalid(false);setUncertain(false);
    try{const raw=await props.submit(attempt.scope,attempt.command);if(!current())return;
      if(!verifyRepairAck(raw,attempt.scope,attempt.command))throw Error('unverified_ack');
      pending.current=null;setSaved(true);latest.current.onSaved(attempt.scope);
    }catch{if(current())setUncertain(true);}
    finally{locked.current=false;if(current())setBusy(false);}
  };
  if(hidden||revoked.current||token.current!==getToken()||!p.isCurrent())return null;
  if(saved)return <p role="status">Изменение подтверждено сервером.</p>;
  const frozen=busy||uncertain,options=repairActions(p.repair,p.allowed);
  const editLabor=(id:string,v:Partial<Draft['labor'][number]>)=>update({labor:draft.labor.map(x=>x.lineId===id?{...x,...v}:x)});
  return <form className="card stack" onSubmit={e=>{e.preventDefault();void save();}}>
    <b>Внутренний ремонт</b>
    <label className="stack">Действие<select disabled={frozen} value={draft.kind} onChange={e=>{if(!pending.current)setDraft(empty(e.target.value as Kind));}}>
      {options.map(k=><option key={k} value={k}>{actionLabels[k]}</option>)}</select></label>
    {draft.kind==='opened'&&<>
      <label className="stack">Плановый срок (МСК)<input type="datetime-local" disabled={frozen} value={draft.due} onChange={e=>update({due:e.target.value})}/></label>
      <b>Связанные неисправности</b>{p.choices.defects.map(x=><label key={x.id} className="row"><input type="checkbox" disabled={frozen}
        checked={draft.defectIds.includes(x.id)} onChange={e=>update({defectIds:e.target.checked?[...draft.defectIds,x.id]:draft.defectIds.filter(id=>id!==x.id)})}/>{x.label}</label>)}
    </>}
    {draft.kind==='reported'&&<>
      <label className="stack">Фактическое окончание (МСК)<input type="datetime-local" disabled={frozen} value={draft.finished} onChange={e=>update({finished:e.target.value})}/></label>
      <b>Трудозатраты</b>
      {draft.labor.map(l=><div key={l.lineId} className="card stack">
        <label className="stack">Сотрудник<select disabled={frozen} value={l.workerId} onChange={e=>editLabor(l.lineId,{workerId:e.target.value})}>
          <option value="">Выберите</option>{p.choices.workers.map(w=><option key={w.id} value={w.id}>{w.label}</option>)}</select></label>
        <label className="stack">Начало (МСК)<input type="datetime-local" disabled={frozen} value={l.from} onChange={e=>editLabor(l.lineId,{from:e.target.value})}/></label>
        <label className="stack">Окончание (МСК)<input type="datetime-local" disabled={frozen} value={l.to} onChange={e=>editLabor(l.lineId,{to:e.target.value})}/></label>
        <label className="stack">Работа<input disabled={frozen} maxLength={2000} value={l.description} onChange={e=>editLabor(l.lineId,{description:e.target.value})}/></label>
        <button type="button" className="btn ghost small" disabled={frozen} onClick={()=>update({labor:draft.labor.filter(x=>x.lineId!==l.lineId)})}>Убрать строку</button>
      </div>)}
      <button type="button" className="btn ghost small" disabled={frozen||draft.labor.length>=200} onClick={()=>{if(typeof crypto.randomUUID==='function')update({labor:[...draft.labor,{lineId:crypto.randomUUID(),workerId:'',from:'',to:'',description:''}]});}}>Добавить трудозатраты</button>
      <b>Материалы из подтверждённых выдач</b>
      {p.choices.issues.map(x=><label className="row" key={x.skuId+':'+x.issueId}><input type="checkbox" disabled={frozen}
        checked={draft.materials.some(m=>m.skuId===x.skuId&&m.issueId===x.issueId)} onChange={e=>{if(typeof crypto.randomUUID==='function')update({materials:e.target.checked?[...draft.materials,{lineId:crypto.randomUUID(),skuId:x.skuId,issueId:x.issueId}]:draft.materials.filter(m=>m.skuId!==x.skuId||m.issueId!==x.issueId)});}}/>{x.label} · {x.quantity} шт.</label>)}
    </>}
    {(draft.kind==='reported'||draft.kind==='confirmed')&&<label className="stack">Подтверждающий документ<select disabled={frozen} value={draft.evidenceRef} onChange={e=>update({evidenceRef:e.target.value})}>
      <option value="">Выберите</option>{(draft.kind==='reported'?p.choices.reports:p.choices.confirmations).map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>}
    {draft.kind!=='started'&&<label className="stack">{draft.kind==='opened'?'Описание':draft.kind==='reported'?'Выполненные работы':'Основание'}<textarea disabled={frozen} maxLength={draft.kind==='opened'||draft.kind==='reported'?4000:2000} value={draft.note} onChange={e=>update({note:e.target.value})}/></label>}
    <span className="note">Только собственные работы. Не создаёт внешнюю заявку, оплату или повторную выдачу материалов.</span>
    {invalid&&<span role="alert">Проверьте поля и выбранные записи.</span>}
    {uncertain&&<span role="alert">Ответ не подтверждён. Повторите исходную отправку; при выходе сначала проверьте реестр.</span>}
    <button className="btn" type="submit" disabled={busy||!options.includes(draft.kind)}>{busy?'Сохранение…':uncertain?'Повторить отправку':'Сохранить'}</button>
  </form>;
}
