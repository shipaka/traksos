import {useEffect,useRef,useState} from 'react';
import {getToken} from '../api.ts';
import {decodeReportingUnits,buildReportingUnitCommand,verifyReportingUnitAck,unitLabels,actionLabels,type Registry,type Draft,type Kind,type Choices,type Command,type UnitKind} from './fleetReportingUnitView.ts';
type Props={enabled:boolean;sessionKey:string;organizationId:string;isCurrent:()=>boolean;allowed:readonly Kind[];choices:Choices;
  load:(org:string)=>Promise<unknown>;submit:(org:string,c:Command)=>Promise<unknown>};
const identity=(p:Props)=>JSON.stringify([p.sessionKey,p.organizationId]);
const empty=(kind:Kind):Draft=>({kind,unitId:'',unitKind:'branch',parentId:'',label:'',vehicleId:'',membershipId:'',reason:''});
const date=(v:number)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'});
export function FleetReportingUnitWorkspace(p:Props){
  if(!p.enabled||!p.isCurrent()||!getToken())return null;
  return <Session key={identity(p)} {...p}/>;
}
function Session(p:Props){
  const latest=useRef(p);latest.current=p;
  const token=useRef(getToken()),initial=useRef(identity(p)),alive=useRef(false),revoked=useRef(false),locked=useRef(false);
  const pending=useRef<Command|null>(null);
  const [registry,setRegistry]=useState<Registry|null>(null),[draft,setDraft]=useState(()=>empty(p.allowed[0]??'unit_created'));
  const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[hidden,setHidden]=useState(false),[failed,setFailed]=useState(false),[invalid,setInvalid]=useState(false);
  const [selected,setSelected]=useState(''),[vehicle,setVehicle]=useState('');
  const current=()=>alive.current&&!revoked.current&&!!token.current&&token.current===getToken()&&latest.current.enabled&&latest.current.isCurrent()&&identity(latest.current)===initial.current;
  useEffect(()=>{
    alive.current=true;
    const hide=()=>{revoked.current=true;pending.current=null;setHidden(true);setRegistry(null);setDraft(empty('unit_created'));};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    return()=>{alive.current=false;pending.current=null;window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);};
  },[]);
  const load=async()=>{
    if(!current()||locked.current||pending.current)return;
    locked.current=true;setBusy(true);setFailed(false);setRegistry(null);
    try{const raw=await latest.current.load(p.organizationId);if(!current())return;
      const r=decodeReportingUnits(raw,p.organizationId);if(!r)throw Error('invalid_registry');setRegistry(r);
    }catch{if(current())setFailed(true);}finally{locked.current=false;if(current())setBusy(false);}
  };
  const update=(patch:Partial<Draft>)=>{if(!locked.current&&!pending.current)setDraft(d=>({...d,...patch}));};
  const save=async()=>{
    if(!current()||locked.current||!registry)return;
    const props=latest.current;
    let cmd=pending.current;
    if(!cmd){
      if(typeof crypto.randomUUID!=='function'){setInvalid(true);return;}
      cmd=buildReportingUnitCommand(registry,draft,props.allowed,props.choices,crypto.randomUUID(),crypto.randomUUID());
      if(!cmd){setInvalid(true);return;}pending.current=cmd;
    }
    if(!props.allowed.includes(cmd.action.kind))return;
    locked.current=true;setBusy(true);setInvalid(false);setUncertain(false);setFailed(false);
    try{const raw=await props.submit(p.organizationId,cmd);if(!current())return;
      const r=verifyReportingUnitAck(raw,p.organizationId,cmd);if(!r)throw Error('unverified_ack');
      pending.current=null;setRegistry(r);setDraft(empty(props.allowed[0]??'unit_created'));
    }catch{if(current())setUncertain(true);}finally{locked.current=false;if(current())setBusy(false);}
  };
  if(hidden||revoked.current||token.current!==getToken()||!p.isCurrent())return null;
  const live=registry?.units.filter(u=>u.archivedAtMs===null)??[];
  const byId=new Map(registry?.units.map(u=>[u.unitId,u])??[]);
  const label=(id:string|null)=>id===null?'Без подразделения':byId.get(id)?.label??'Неизвестно';
  const unit=byId.get(selected),v=registry?.vehicles.find(x=>x.vehicleId===vehicle);
  const frozen=busy||uncertain;
  function tree(parent:string|null,depth=0):React.ReactNode{
    return (registry?.units??[]).filter(u=>u.parentId===parent).map(u=><div className="stack" key={u.unitId} style={{paddingLeft:depth?12:0}}>
      <button type="button" className="btn ghost small" onClick={()=>setSelected(u.unitId)}>{unitLabels[u.kind]} · {u.label}{u.archivedAtMs!==null?' (архив)':''}</button>
      {tree(u.unitId,depth+1)}
    </div>);
  }
  return <section className="card stack" aria-label="Подразделения автопарка">
    <b>Филиалы, базы и группы</b><span className="note">Назначение подразделения и ответственного не выдаёт права доступа.</span>
    <button className="btn ghost small" type="button" disabled={frozen} onClick={()=>void load()}>{registry?'Обновить':'Показать подразделения'}</button>
    {busy&&<span role="status">Загрузка…</span>}{failed&&<span role="alert">Реестр недоступен. Проверьте права.</span>}
    {registry&&<>
      {registry.units.length?tree(null):<span>Подразделения не зарегистрированы.</span>}
      {unit&&<article className="card stack">
        <b>{unit.label} · {unitLabels[unit.kind]}</b>
        <span>Записанный ответственный: {unit.recordedResponsibleMembershipId===null?'Не назначен':p.choices.memberships.find(m=>m.id===unit.recordedResponsibleMembershipId)?.label??'Текущее членство не подтверждено'}</span>
        <span className="note">История названий и ответственности (МСК); не подтверждает текущий доступ.</span>
        {unit.labels.map(x=><span key={x.eventId}>{date(x.atMs)} · {x.value}</span>)}
        {unit.responsibles.map(x=><span key={x.eventId}>{date(x.atMs)} · {x.value===null?'Ответственный снят':p.choices.memberships.find(m=>m.id===x.value)?.label??'Историческое назначение'}</span>)}
      </article>}
      <label className="stack">История транспорта<select value={vehicle} onChange={e=>setVehicle(e.target.value)}>
        <option value="">Выберите ТС</option>{p.choices.vehicles.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>
      {vehicle&&<article className="stack">{v?v.assignments.map(x=><span key={x.eventId}>{date(x.atMs)} · {label(x.value)}</span>):<span>История принадлежности неизвестна.</span>}</article>}
      {!!p.allowed.length&&<form className="card stack" onSubmit={e=>{e.preventDefault();void save();}}>
        <label className="stack">Действие<select disabled={frozen} value={draft.kind} onChange={e=>{if(!pending.current)setDraft(empty(e.target.value as Kind));}}>
          {p.allowed.map(k=><option key={k} value={k}>{actionLabels[k]}</option>)}</select></label>
        {draft.kind==='unit_created'&&<>
          <label className="stack">Вид<select disabled={frozen} value={draft.unitKind} onChange={e=>update({unitKind:e.target.value as UnitKind,parentId:''})}>
            {Object.entries(unitLabels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
          <label className="stack">Родительское подразделение<select disabled={frozen} value={draft.parentId} onChange={e=>update({parentId:e.target.value})}>
            <option value="">Корневое</option>{live.filter(x=>draft.unitKind!=='branch'&&x.kind!=='group'&&(draft.unitKind!=='base'||x.kind==='branch')).map(x=><option key={x.unitId} value={x.unitId}>{x.label}</option>)}</select></label>
        </>}
        {draft.kind!=='unit_created'&&<label className="stack">Подразделение<select disabled={frozen} value={draft.unitId} onChange={e=>update({unitId:e.target.value})}>
          <option value="">{draft.kind==='vehicle_assigned'?'Без подразделения':'Выберите'}</option>{live.map(x=><option key={x.unitId} value={x.unitId}>{x.label}</option>)}</select></label>}
        {(draft.kind==='unit_created'||draft.kind==='unit_renamed')&&<label className="stack">Название<input maxLength={120} disabled={frozen} value={draft.label} onChange={e=>update({label:e.target.value})}/></label>}
        {draft.kind==='vehicle_assigned'&&<label className="stack">Автомобиль<select disabled={frozen} value={draft.vehicleId} onChange={e=>update({vehicleId:e.target.value})}>
          <option value="">Выберите</option>{p.choices.vehicles.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>}
        {draft.kind==='responsible_changed'&&<label className="stack">Ответственный<select disabled={frozen} value={draft.membershipId} onChange={e=>update({membershipId:e.target.value})}>
          <option value="">Снять ответственного</option>{p.choices.memberships.map(x=><option key={x.id} value={x.id}>{x.label}</option>)}</select></label>}
        {draft.kind!=='unit_created'&&<label className="stack">Основание<textarea disabled={frozen} maxLength={2000} value={draft.reason} onChange={e=>update({reason:e.target.value})}/></label>}
        {invalid&&<span role="alert">Проверьте выбранные записи и основание.</span>}
        {uncertain&&<span role="alert">Ответ не подтверждён. Повторите исходную отправку; при выходе сначала сверьте реестр.</span>}
        <button type="submit" className="btn" disabled={busy||!p.allowed.includes(draft.kind)}>{busy?'Сохранение…':uncertain?'Повторить отправку':'Сохранить'}</button>
      </form>}
    </>}
  </section>;
}
