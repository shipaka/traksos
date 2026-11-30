import {useEffect,useRef,useState} from 'react';
import {decodeDraftReply,freezeDraft,validDraftSelection,validGarageChoices,canLeaveInsuranceDraft,type DraftPayload,type DraftReply,type GarageChoice} from './insuranceGroupDraftActions.ts';

type Props={
  /** Parent changes sessionKey on every account/capability transition. */
  sessionKey:string;enabled:boolean;garage:readonly GarageChoice[];maxVehicles:number;
  isCurrent:()=>boolean;
  createDraft:(payload:DraftPayload)=>Promise<unknown>;
  onCreated:(draft:DraftReply)=>void;
  onBack?:()=>void;
};
export function InsuranceGroupDraftPanel(p:Props){
  if(!p.enabled)return null;
  return <DraftSession key={p.sessionKey} {...p}/>;
}
function DraftSession(p:Props){
  const latest=useRef(p);latest.current=p;
  const alive=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const lock=useRef(false),pendingRef=useRef<DraftPayload|null>(null);
  const [pending,setPending]=useState<DraftPayload|null>(null);
  const [selected,setSelected]=useState<string[]>([]);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [confirmed,setConfirmed]=useState<DraftReply|null>(null);
  const confirmedRef=useRef(false);
  const current=()=>alive.current&&latest.current.enabled&&latest.current.sessionKey===p.sessionKey&&latest.current.isCurrent();
  const toggle=(id:string)=>{
    if(lock.current||pendingRef.current||confirmedRef.current||!current())return;
    setSelected(prev=>prev.includes(id)?prev.filter(v=>v!==id):
      prev.length<p.maxVehicles?[...prev,id]:prev);
    setError('');
  };
  const submit=async()=>{
    if(lock.current||confirmedRef.current||!current())return;
    const currentProps=latest.current;
    const old=pendingRef.current;
    if(!validDraftSelection(currentProps.garage,old?.vehicleIds??selected,currentProps.maxVehicles)){
      setError('Проверьте доступность выбранных машин. Состав ранее отправленного черновика не изменяется.');return;
    }
    let payload:DraftPayload|null=old;
    if(!payload){
      if(typeof globalThis.crypto?.randomUUID!=='function'){
        setError('Безопасное создание черновика недоступно на этом устройстве.');return;
      }
      payload=freezeDraft(currentProps.garage,selected,currentProps.maxVehicles,globalThis.crypto.randomUUID());
      if(!payload)return;
    }
    lock.current=true;pendingRef.current=payload;setPending(payload);setBusy(true);setError('');
    let reply:DraftReply|null=null;
    try{
      const value=await currentProps.createDraft(payload);
      if(!current())return;
      reply=decodeDraftReply(value,payload);
      if(!reply)throw new Error('unconfirmed_draft');
      confirmedRef.current=true;setConfirmed(reply);
    }catch{
      if(current())setError('Результат не подтверждён. Повторите тот же запрос — новый черновик не создаётся.');
    }finally{
      lock.current=false;
      if(current())setBusy(false);
    }
    if(reply&&current())latest.current.onCreated(reply);
  };
  if(!validGarageChoices(p.garage,p.maxVehicles))
    return <section className="card stack" role="alert">Не удалось проверить список машин или доступный размер группы.</section>;
  const back=()=>{
    if(current()&&canLeaveInsuranceDraft(lock.current,pendingRef.current,confirmedRef.current))
      latest.current.onBack?.();
  };
  const frozen=!!pending||busy||!!confirmed;
  const canSubmit=!busy&&!confirmed&&validDraftSelection(p.garage,pending?.vehicleIds??selected,p.maxVehicles);
  return <section className="card stack" aria-label="Выбор машин для группового страхования">
    {p.onBack&&<button type="button" className="btn ghost" disabled={!canLeaveInsuranceDraft(busy,pending,!!confirmed)} onClick={back}>Назад к группам</button>}
    <b>Выберите технику для страхования</b>
    <span className="note">Создаётся только общий черновик. Каждая анкета будет проверена и отправлена агенту отдельно с вашим согласием.</span>
    <div aria-live="polite">Выбрано: {selected.length} из {p.maxVehicles}</div>
    {p.garage.length===0&&<span className="note">В гараже нет доступных машин.</span>}
    {p.garage.map(v=><label className="row" key={v.id}>
      <input type="checkbox" checked={selected.includes(v.id)} disabled={frozen||(!selected.includes(v.id)&&selected.length>=p.maxVehicles)}
        onChange={()=>toggle(v.id)}/><span>{v.label}</span>
    </label>)}
    {error&&<div className="note" role="alert">{error}</div>}
    {pending&&!confirmed&&!canSubmit&&!busy&&<span className="note">Состав техники изменился. Повтор недоступен до восстановления доступа; не создавайте новую группу для обхода сверки.</span>}
    {confirmed?<div role="status">Черновик зарегистрирован. Страховые заявки ещё не отправлены.</div>:
      <button className="btn" type="button" disabled={!canSubmit} onClick={()=>void submit()}>
        {busy?'Создаём черновик…':pending?'Повторить тот же запрос':'Создать групповой черновик'}
      </button>}
    {pending&&!confirmed&&<span className="note">Не закрывайте экран до подтверждения результата. Ключ повтора хранится только в текущем сеансе экрана.</span>}
  </section>;
}
