import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {decodeDefectDetail,type DefectSummary,type VehicleScope} from './fleetDefectView.ts';
import {actionLabels,possibleActions,buildDefectCommand,type ActionKind,type ActionDraft,type Choices,type Command,type CommandScope} from './fleetDefectCommands.ts';

type Props={enabled:boolean;sessionKey:string;scope:VehicleScope;defect:DefectSummary|null;
  allowed:readonly ActionKind[];choices:Choices;isCurrent:()=>boolean;
  submit:(scope:CommandScope,command:Command)=>Promise<unknown>;
  onSaved:(scope:CommandScope)=>void};
const identity=(p:Props)=>JSON.stringify([p.sessionKey,p.scope.organizationId,p.scope.vehicleId,p.defect?.defectId??null,p.defect?.version??0]);
const initialDraft=(kind:ActionKind):ActionDraft=>({kind,note:'',priority:'',ref:'',due:''});
export function FleetDefectActionForm(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken()||!possibleActions(p.defect,p.allowed).length)return null;
  return <CommandSession key={identity(p)} {...p}/>;
}
function CommandSession(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),invalid=useRef(false),locked=useRef(false);
  const pending=useRef<{scope:CommandScope;command:Command}|null>(null);
  const [draft,setDraft]=useState<ActionDraft>(()=>initialDraft(possibleActions(p.defect,p.allowed)[0]));
  const [hidden,setHidden]=useState(false),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[saved,setSaved]=useState(false),[invalidDraft,setInvalidDraft]=useState(false);
  const current=()=>alive.current&&!invalid.current&&!!token.current&&token.current===getToken()&&
    latest.current.enabled&&latest.current.isCurrent()&&identity(latest.current)===initial.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{invalid.current=true;pending.current=null;setHidden(true);setDraft(initialDraft('reported'));};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;pending.current=null;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const options=possibleActions(p.defect,p.allowed);
  const update=(patch:Partial<ActionDraft>)=>{if(!locked.current&&!pending.current&&!saved)setDraft(d=>({...d,...patch}));};
  const save=async()=>{
    if(!current()||locked.current||saved)return;
    const currentProps=latest.current;
    let attempt=pending.current;
    if(!attempt){
      if(typeof crypto.randomUUID!=='function'){setInvalidDraft(true);return;}
      const command=buildDefectCommand(currentProps.defect,currentProps.allowed,draft,currentProps.choices,crypto.randomUUID(),Date.now());
      if(!command){setInvalidDraft(true);return;}
      attempt={scope:{...currentProps.scope,defectId:currentProps.defect?.defectId??crypto.randomUUID()},command};
      pending.current=attempt;
    }
    // A retry keeps the original event, version and defect IDs. Do not retry
    // after losing the capability, even if an earlier response was lost.
    if(!possibleActions(currentProps.defect,currentProps.allowed).includes(attempt.command.action.kind))return;
    locked.current=true;setBusy(true);setInvalidDraft(false);setUncertain(false);
    try{
      const raw=await currentProps.submit(attempt.scope,attempt.command);
      if(!current())return;
      const detail=decodeDefectDetail(raw,attempt.scope,attempt.scope.defectId);
      const full=raw as {defect?:{history?:Array<{id?:string;kind?:string}>}};
      if(!detail||detail.version<attempt.command.expectedVersion+1||
        !full.defect?.history?.some(e=>e.id===attempt!.command.eventId&&e.kind===attempt!.command.action.kind))throw Error('unverified_ack');
      pending.current=null;setSaved(true);latest.current.onSaved(attempt.scope);
    }catch{if(current())setUncertain(true);}
    finally{locked.current=false;if(current())setBusy(false);}
  };
  if(hidden||invalid.current||token.current!==getToken()||!p.isCurrent())return null;
  if(saved)return <p role="status">Изменение подтверждено сервером.</p>;
  const frozen=busy||uncertain;
  const noteRequired=['reported','triaged','deferred','confirmed','reopened'].includes(draft.kind);
  const choiceList=draft.kind==='assigned'?p.choices.assignees:draft.kind==='repair_started'?p.choices.repairs:
    draft.kind==='repair_reported'?p.choices.repairEvidence:draft.kind==='confirmed'?p.choices.verificationEvidence:null;
  return <form className="card stack" onSubmit={e=>{e.preventDefault();void save();}}>
    <b>Действия по неисправности</b>
    <label className="stack">Действие<select disabled={frozen} value={draft.kind} onChange={e=>{if(!pending.current)setDraft(initialDraft(e.target.value as ActionKind));}}>
      {options.map(k=><option key={k} value={k}>{actionLabels[k]}</option>)}
    </select></label>
    {draft.kind==='triaged'&&<label className="stack">Срочность<select disabled={frozen} value={draft.priority} onChange={e=>update({priority:e.target.value})}>
      <option value="">Выберите</option><option value="routine">Плановая</option><option value="urgent">Срочная</option><option value="critical">Критическая</option>
    </select></label>}
    {choiceList&&<label className="stack">{draft.kind==='assigned'?'Ответственный':draft.kind==='repair_started'?'Связанный ремонт':'Подтверждающий материал'}
      <select disabled={frozen} value={draft.ref} onChange={e=>update({ref:e.target.value})}><option value="">Выберите</option>{choiceList.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select>
      {!choiceList.length&&<span className="note">Нет доступных вариантов.</span>}
    </label>}
    {(draft.kind==='assigned'||draft.kind==='deferred')&&<label className="stack">Срок (МСК)<input type="datetime-local" disabled={frozen} value={draft.due} onChange={e=>update({due:e.target.value})}/></label>}
    {noteRequired&&<label className="stack">{draft.kind==='reported'?'Описание неисправности':'Причина / основание'}<textarea disabled={frozen} maxLength={2000} value={draft.note} onChange={e=>update({note:e.target.value})}/></label>}
    <span className="note">Изменение не создаёт платный заказ и не подтверждает пригодность машины к эксплуатации.</span>
    {invalidDraft&&<span role="alert">Проверьте поля и доступные варианты.</span>}
    {uncertain&&<span role="alert">Результат не подтверждён. Повторите ту же команду; новая запись не создаётся при успешном предыдущем сохранении. При изменении версии обновите карточку.</span>}
    <button className="btn" type="submit" disabled={busy||!options.includes(draft.kind)}>{busy?'Сохранение…':uncertain?'Повторить отправку':'Сохранить'}</button>
  </form>;
}
