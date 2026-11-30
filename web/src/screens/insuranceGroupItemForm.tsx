import {useEffect,useRef,useState} from 'react';
import {VEHICLE_FIELDS,prefillInsuranceVehicle,type VehicleKey} from '../insuranceVehicleFields.ts';
import {prepareGroupItem,decodeGroupItemReply,insuranceFieldLimit,type CommonInsurance,type ItemPayload,type ItemReply} from './insuranceGroupItemActions.ts';

type Props={
  sessionKey:string;groupId:string;vehicleId:string;vehicleLabel:string;
  garageVehicle:Record<string,unknown>;common:CommonInsurance;
  agents:readonly {id:string;name:string}[];
  onCommonChange:(value:CommonInsurance)=>void;
  /** Parent verifies live account, group and current authorized vehicle. */
  isCurrent:()=>boolean;eligible:boolean;
  submitItem:(groupId:string,vehicleId:string,payload:ItemPayload)=>Promise<unknown>;
  onConfirmed:(reply:ItemReply)=>void;onReconcile:()=>void;
};
export function InsuranceGroupItemForm(p:Props){
  return <ItemSession key={JSON.stringify([p.sessionKey,p.groupId,p.vehicleId])} {...p}/>;
}
function ItemSession(p:Props){
  const [truck,setTruck]=useState(()=>prefillInsuranceVehicle(p.garageVehicle));
  const [comment,setComment]=useState('');
  const [consentFor,setConsentFor]=useState<string|null>(null);
  const [pending,setPending]=useState<ItemPayload|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const latest=useRef(p);latest.current=p;
  const alive=useRef(false),lock=useRef(false),done=useRef(false),pendingRef=useRef<ItemPayload|null>(null);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const current=()=>alive.current&&latest.current.sessionKey===p.sessionKey&&latest.current.groupId===p.groupId&&latest.current.vehicleId===p.vehicleId&&latest.current.isCurrent();
  const agentIds=p.agents.map(a=>a.id);
  const signature=JSON.stringify([p.common,truck,comment,p.agents.find(a=>a.id===p.common.agentId)?.name??'']);
  const checked=consentFor===signature;
  const disabled=busy||!!pending||confirmed||!p.eligible;
  const updateCommon=(key:keyof CommonInsurance,value:string)=>{
    if(lock.current||pendingRef.current||done.current||!current())return;
    setConsentFor(null);setError('');p.onCommonChange({...p.common,[key]:value});
  };
  const updateTruck=(key:VehicleKey,value:string)=>{
    if(lock.current||pendingRef.current||done.current||!current())return;
    setConsentFor(null);setError('');setTruck(prev=>({...prev,[key]:value}));
  };
  const submit=async()=>{
    if(lock.current||done.current||!current()||!latest.current.eligible)return;
    const old=pendingRef.current;
    const payload=old??prepareGroupItem(p.common,truck,comment,checked,agentIds);
    if(!payload){setError('Проверьте обязательные поля, агента и согласие.');return;}
    if(!latest.current.agents.some(a=>a.id===payload.insurance.agentId)){
      setError('Агент недоступен. Сначала обновите состояние заявки.');return;
    }
    lock.current=true;pendingRef.current=payload;setPending(payload);setBusy(true);setError('');
    let result:ItemReply|null=null;
    try{
      const raw=await latest.current.submitItem(p.groupId,p.vehicleId,payload);
      if(!current())return;
      result=decodeGroupItemReply(raw);
      if(!result)throw new Error('unconfirmed_item');
      done.current=true;setConfirmed(true);
      if(result.notification==='unknown')setError('Заявка зарегистрирована, доставка уведомления агенту не подтверждена.');
    }catch{
      if(current())setError('Результат не подтверждён. Проверьте статус либо повторите тот же запрос без изменения данных.');
    }finally{
      lock.current=false;
      if(current())setBusy(false);
    }
    if(result&&current())latest.current.onConfirmed(result);
  };
  const shownCommon=pending?{agentId:pending.insurance.agentId,...pending.insurance.details.applicant}:p.common;
  const shownTruck=pending?.insurance.details.vehicle??truck;
  return <section className="card stack" aria-label="Анкета машины для группового страхования">
    <b>{p.vehicleLabel}</b>
    <span className="note">Общие данные страхователя сохраняются при переходе к следующей машине в этом сеансе. Анкета каждой машины отправляется отдельно.</span>
    <label>Страховой агент<select className="field" disabled={disabled} value={shownCommon.agentId}
      onChange={e=>updateCommon('agentId',e.target.value)}>
      <option value="">Выберите агента</option>
      {p.agents.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
    </select></label>
    <div className="insurance-field-grid">
      {([['lastName','Фамилия'],['firstName','Имя'],['middleName','Отчество (при наличии)']] as const).map(([key,label])=>
        <label key={key}>{label}<input className="field" maxLength={90} value={shownCommon[key]} disabled={disabled}
          onChange={e=>updateCommon(key,e.target.value)}/></label>)}
    </div>
    <div className="insurance-field-grid">
      {VEHICLE_FIELDS.map(([key,label])=><label key={key}>{label}
        <input className="field" value={shownTruck[key]} maxLength={insuranceFieldLimit(key)} disabled={disabled}
          inputMode={key==='year'?'numeric':'text'} onChange={e=>updateTruck(key,e.target.value)}/>
      </label>)}
    </div>
    <label>Комментарий<textarea className="field" maxLength={2000} value={pending?.comment??comment} disabled={disabled}
      onChange={e=>{setComment(e.target.value);setConsentFor(null);}}/></label>
    <label className="agree"><input type="checkbox" checked={!!pending||checked} disabled={disabled}
      onChange={e=>setConsentFor(e.target.checked?signature:null)}/>
      <span>Согласен на передачу указанных ФИО и данных именно этой машины выбранному страховому агенту для обработки заявки. <a href="#/offer/privacy">Подробнее о данных</a></span>
    </label>
    {error&&<div role="alert" className="note">{error}</div>}
    {confirmed?<span role="status">Заявка зарегистрирована. Это ещё не готовый полис.</span>:
      <button className="btn" type="button" disabled={busy||!p.eligible||(!pending&&!checked)} onClick={()=>void submit()}>
        {busy?'Отправляем…':pending?'Повторить тот же запрос':'Отправить заявку по этой машине'}
      </button>}
    {pending&&!busy&&<button className="btn ghost" type="button" onClick={()=>{if(current())p.onReconcile();}}>Проверить текущий статус</button>}
    {pending&&!confirmed&&<span className="note">Не изменяйте анкету до сверки результата. Данные повтора хранятся только на открытом экране.</span>}
  </section>;
}
