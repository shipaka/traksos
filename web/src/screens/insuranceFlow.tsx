import {clearInsurancePending,insuranceMessageHash,keepInsurancePending,readInsurancePending,type InsurancePending} from './insuranceMessagePending20261213.ts';
import {useEffect,useMemo,useRef,useState} from 'react';
import {ApiError,authedImage,fmtTime,get,getSessionEpoch,post,rub} from '../api.ts';
import {go,useAction,useLoad,useMe,useToast,Loading} from '../ui.tsx';
import {cameFromNotice,noticeReturnScope} from './notificationHistoryReturn20261213.ts';
import {insuranceReturnScope,insuranceReturnRoute} from '../insuranceListReturn.ts';
import {insuranceFieldLimits,insuranceVehicleError,findInsuranceReadback,availableInsuranceChoice,type InsuranceSubmitted} from './insuranceApplicationQa20261210.ts';
import { INSURANCE_STAGES, insurancePresentation, insuranceStepIndex } from '../insurancePresentation.ts';

const VEHICLE_FIELDS=[
  ['brand','Марка *'],['model','Модель *'],['year','Год выпуска *'],
  ['plate','Государственный номер *'],['vin','VIN / номер рамы *'],
  ['category','Категория ТС'],['bodyType','Тип кузова / назначение'],
  ['chassisNumber','Номер шасси'],['engineNumber','Номер двигателя'],
  ['enginePower','Мощность двигателя (л. с.)'],
  ['maximumMass','Разрешённая максимальная масса (кг)'],
  ['emptyMass','Масса без нагрузки (кг)'],
  ['registrationCertificate','Серия и номер СТС'],
  ['registrationRegion','Регион регистрации'],
  ['trailerPlate','Номер прицепа / полуприцепа'],
  ['usage','Использование транспорта'],
] as const;
type VehicleKey=typeof VEHICLE_FIELDS[number][0];
type Offer={id:string;company:string;product:string;premium_kopecks:number;description:string;coverage:string};
type CaseData={request:{id:string;owner_id:string;assigned_to:string;status:string;insurance_stage:string|null;insurance_details?:any;
  insurance_choice_id:string|null;brand:string;model:string;year:number;plate:string;agent_name:string;created_at:string;policy_expires_on:string|null},
  proposals:Offer[];messages:{id:number;kind:string;body:string;created_at:string;sender:'you'|'agent'|'client'|'system';request_key?:string|null}[];
  hasPolicy:boolean;isClient:boolean;isPartner:boolean};
const caseRecord=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const safeLabel=(x:unknown)=>x==null||typeof x==='string'||typeof x==='number';
function decodeCaseRead(value:unknown,requestId:string):CaseData {
  if(!caseRecord(value)||!caseRecord(value.request)||value.request.id!==requestId||
    typeof value.request.status!=='string'||
    !['brand','model','plate','year','agent_name','policy_expires_on','insurance_stage'].every(k=>safeLabel((value.request as Record<string,unknown>)[k]))||
    !Array.isArray(value.proposals)||!value.proposals.every(o=>caseRecord(o)&&typeof o.id==='string'&&
      ['company','product','premium_kopecks','coverage','description'].every(k=>safeLabel(o[k])))||
    !Array.isArray(value.messages)||!value.messages.every(m=>caseRecord(m)&&
      ['string','number'].includes(typeof m.id)&&typeof m.body==='string'&&typeof m.created_at==='string')||
    typeof value.isClient!=='boolean'||typeof value.isPartner!=='boolean'||typeof value.hasPolicy!=='boolean')
    throw new Error('Получены неполные данные страховой заявки.');
  return value as unknown as CaseData;
}
const stepLabels:Record<string,string>={
  received:'Получено',preparing:'Принято в работу · расчёт',
  offers_sent:'Предложения отправлены',selected:'Клиент выбрал предложение',
  processing:'Принято в работу · оформление',policy_sent:'Полис отправлен'};
const insuranceStatus=(key:string|null|undefined)=>stepLabels[key||'']??'На рассмотрении';
const emptyVehicle=()=>Object.fromEntries(VEHICLE_FIELDS.map(([name])=>[name,''])) as Record<VehicleKey,string>;

// The server accepts integer kopecks, between 1 and 1_000_000_000.
// Reject scientific notation and extra decimals rather than silently rounding.
function quoteKopecks(input:string):number {
  const normalized=input.replace(/[\s\u00a0\u202f]/g,'').replace(',','.');
  if(!/^\d+(?:\.\d{1,2})?$/.test(normalized))return Number.NaN;
  const [whole,fraction='']=normalized.split('.');
  const result=Number(whole)*100+Number(fraction.padEnd(2,'0'));
  return Number.isSafeInteger(result)&&result>0&&result<=1_000_000_000?result:Number.NaN;
}

// Match the backend's UTC date contract: real calendar day strictly after today.
function futurePolicyExpiry(value:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const parsed=new Date(value+'T00:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value
    &&value>new Date().toISOString().slice(0,10);
}

export function InsuranceApplication({vehicleId}:{vehicleId:string}){
  const {me}=useMe();
  const toast=useToast();
  const agents=useLoad(()=>get<{id:string;name:string}[]>('/api/insurance/agents'),[]);
  const vehicles=useLoad(()=>get<any[]>('/api/vehicles'),[]);
  const [agentId,setAgentId]=useState('');
  const [step,setStep]=useState(0);
  const formRef=useRef<HTMLFormElement>(null);
  const [validationError,setValidationError]=useState<{step:number;key:string;message:string}|null>(null);
  const reportError=(errorStep:number,key:string,message:string)=>{
    setStep(errorStep);
    setValidationError({step:errorStep,key,message});
  };
  // Step transitions can remount the target field. Focus after React paints it.
  useEffect(()=>{
    if(!validationError||validationError.step!==step)return;
    formRef.current?.querySelector<HTMLElement>('[data-insurance-field="'+validationError.key+'"]')?.focus();
  },[validationError,step]);
  const [selectedVehicleId,setSelectedVehicleId]=useState(vehicleId);
  const [showVehicleDetails,setShowVehicleDetails]=useState(false);
  const [applicant,setApplicant]=useState({lastName:'',firstName:'',middleName:''});
  const [truck,setTruck]=useState<Record<VehicleKey,string>>(emptyVehicle);
  const [comment,setComment]=useState('');
  const [consent,setConsent]=useState(false);
  const [busy,setBusy]=useState(false),[pending,setPending]=useState<InsuranceSubmitted|null>(null),[receipt,setReceipt]=useState(''),[submitError,setSubmitError]=useState('');
  const submitLock=useRef(false),stepHeading=useRef<HTMLSpanElement>(null);
  const driver=!!me?.owner_id;
  useEffect(()=>{if(!validationError)stepHeading.current?.focus();},[step]);
  useEffect(()=>{if(driver&&!selectedVehicleId&&vehicles.data?.length)setSelectedVehicleId(vehicles.data[0].id);},[driver,vehicles.data,selectedVehicleId]);
  useEffect(()=>{
    if(!me?.name)return;
    const words=me.name.trim().split(/\s+/);
    if(words.length>=2)setApplicant({lastName:words[0]||'',firstName:words[1]||'',middleName:words.slice(2).join(' ')});
  },[me?.name]);
  const vehicle=(vehicles.data??[]).find(v=>v.id===selectedVehicleId);
  useEffect(()=>{
    // Switching vehicles must not leak fields from the previously selected truck.
    if(!vehicle){setTruck(emptyVehicle());return;}
    setTruck({...emptyVehicle(),
      brand:String(vehicle.brand??''),model:String(vehicle.model??''),
      year:String(vehicle.year??''),plate:String(vehicle.plate??''),
      vin:String(vehicle.vin??vehicle.vin_code??''),
      trailerPlate:String(vehicle.trailer_plate??'')});
  },[vehicle?.id]);
  const fill=(key:VehicleKey,value:string)=>setTruck(prev=>({...prev,[key]:value}));
  const validateStep=(index:number)=>{
    if(index===0&&!agents.data?.some(a=>a.id===agentId)){
      reportError(0,'agent','Выберите страхового агента.');return false;
    }
    if(index===1&&(!applicant.lastName.trim()||!applicant.firstName.trim())){
      const key=!applicant.lastName.trim()?'lastName':'firstName';
      reportError(1,key,key==='lastName'?'Укажите фамилию страхователя.':'Укажите имя страхователя.');
      return false;
    }
    if(index===2){
      if(driver&&!selectedVehicleId){reportError(2,'vehicle','Выберите назначенный автомобиль или обратитесь к владельцу парка.');return false;}
      const invalid=insuranceVehicleError(truck);
      if(invalid){
        const label=VEHICLE_FIELDS.find(([key])=>key===invalid.key)?.[1]?.replace(' *','')??'поле';
        if(!['brand','model','year','plate','vin'].includes(invalid.key))setShowVehicleDetails(true);
        reportError(2,invalid.key,label+': '+invalid.message);
        return false;
      }
    }
    if(index===3&&!consent){
      reportError(3,'consent','Подтвердите согласие на передачу данных страховому партнёру.');
      return false;
    }
    return true;
  };
  const nextStep=()=>{
    if(!validateStep(step))return;
    setValidationError(null);
    setStep(v=>Math.min(3,v+1));
  };
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(submitLock.current||pending||!me?.id)return;
    for(const index of [0,1,2,3]){
      if(!validateStep(index))return;
    }
    setValidationError(null);
    const snapshot:InsuranceSubmitted={vehicleId:selectedVehicleId,agentId,applicant:{...applicant},vehicle:{...truck},comment,requester:me.id,startedAt:Date.now()};
    submitLock.current=true;setBusy(true);setPending(snapshot);setSubmitError('');setReceipt('');
    try{
      const result=await post<{id:string}>('/api/vehicle-service-requests',{
        kind:'insurance',...(snapshot.vehicleId?{vehicleId:snapshot.vehicleId}:{}),comment:snapshot.comment,
        insurance:{agentId:snapshot.agentId,consentToPartner:true,details:{applicant:snapshot.applicant,vehicle:snapshot.vehicle}},
      });
      if(!result||typeof result.id!=='string')throw Error('receipt');
      setPending(null);toast('Заявка отправлена выбранному страховому агенту');go('insurance/request/'+result.id);
    }catch(e){
      if(e instanceof ApiError&&e.status===400&&['insurance_year','insurance_vin','insurance_vehicle_fields','validation','vehicle_conflict'].includes(e.code)){
        setPending(null);reportError(2,e.code==='insurance_year'?'year':e.code==='insurance_vin'?'vin':'brand',e.message);
      }else await reconcile(snapshot);
    }
    finally{submitLock.current=false;setBusy(false);}
  };
  async function reconcile(snapshot:InsuranceSubmitted){
    try{
      const id=findInsuranceReadback(await get('/api/vehicle-service-requests'),snapshot);
      setReceipt(id??'');
      setSubmitError(id?'Найдена заявка с отправленными данными. Откройте её вместо повторной отправки.':'Отправка не подтверждена. Проверьте гараж и повторите только сверку. Новая запись заблокирована.');
    }catch{setSubmitError('Ответ отправки неизвестен. Не удалось сверить заявки. Повторите только чтение.');}
  }
  async function checkAgain(){
    if(!pending||submitLock.current)return;
    submitLock.current=true;setBusy(true);
    try{await reconcile(pending);}finally{submitLock.current=false;setBusy(false);}
  }
  function newAttempt(){
    if(confirm('Вы проверили гараж и убедились, что отправленная заявка отсутствует? Начать отдельную попытку?')){setPending(null);setSubmitError('');setReceipt('');}
  }
  const locked=busy||!!pending;
  const agentName=agents.data?.find(a=>a.id===agentId)?.name??'Агент не выбран';
  return <main className="insurance-workflow stack">
    {!locked&&<a className="insurance-back" href="#/garage">← Мой гараж</a>}
    <section className="insurance-workflow-hero">
      <span>TRAKSOS · СТРАХОВАНИЕ</span><h1>Заявка на страхование грузовика</h1>
      <p>Выберите агента, проверьте свои данные и сведения о технике. Предложения и готовый полис придут в переписку по этой заявке.</p>
    </section>
    <div className="banner" role="note">Страховой агент оформляет документы вручную. Расчёт и выпуск полиса через API страховой компании пока не подключены.</div>
    {(!vehicles.data||!agents.data)?<section className="card stack" role="status">
      <Loading error={vehicles.error||agents.error}/>
      {(vehicles.error||agents.error)&&<button className="btn ghost" type="button"
        onClick={()=>{if(!vehicles.data)void vehicles.reload();if(!agents.data)void agents.reload();}}>
        Повторить загрузку данных
      </button>}
    </section>:
    <form ref={formRef} className="stack" onSubmit={submit} noValidate>
      {busy&&<p role="status">Отправка или сверка заявки…</p>}
      {submitError&&<p role="alert">{submitError}</p>}
      {pending&&!busy&&<div className="stack">
        {receipt?<a className="btn" href={'#/insurance/request/'+receipt}>Открыть найденную заявку</a>:<><button type="button" className="btn ghost" onClick={()=>void checkAgain()}>Сверить отправку</button><a href="#/garage" target="_blank" rel="noopener noreferrer">Проверить гараж в новой вкладке</a><button type="button" className="btn ghost" onClick={newAttempt}>Начать отдельную попытку после сверки</button></>}
      </div>}
      <fieldset disabled={locked} className="stack" style={{border:0,padding:0,margin:0,minWidth:0}}>
      <nav className="insurance-step-navigation" aria-label="Этапы страховой заявки">
        {['Агент','Страхователь','Автомобиль','Отправка'].map((label,index)=><button
          type="button" key={label} className={'btn ghost'+(step===index?' active':'')}
          aria-current={step===index?'step':undefined} disabled={index>step}
          onClick={()=>{setValidationError(null);setStep(index);}}>{index+1}. {label}</button>)}
      </nav>
      {validationError&&validationError.step===step&&
        <div className="insurance-validation-alert" id="insurance-form-error" role="alert">
          {validationError.message}
        </div>}
      {step===0&&<section className="card stack">
        <span ref={stepHeading} tabIndex={-1} className="insurance-step-title">01 · Кому отправить</span><h2>Страховой агент</h2>
        <label>Выберите партнёра
          <select className="field" value={agentId} data-insurance-field="agent"
            aria-invalid={validationError?.key==='agent'||undefined}
            aria-describedby={validationError?.key==='agent'?'insurance-form-error':undefined}
            onChange={e=>{setAgentId(e.target.value);setConsent(false);setValidationError(null);}} required>
            <option value="">Выберите страхового агента</option>
            {agents.data.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
          {validationError?.key==='agent'&&<small className="insurance-field-inline-error">{validationError.message}</small>}
        </label>
        {agents.data.length===0&&<div className="stack"><span className="note">Сейчас подать заявку нельзя: нет доступных страховых агентов.</span><button type="button" className="btn ghost" onClick={()=>void agents.reload()}>Проверить доступность</button></div>}
      </section>}
      {step===1&&<section className="card stack">
        <span ref={stepHeading} tabIndex={-1} className="insurance-step-title">02 · Кто страхует</span><h2>Страхователь</h2>
        <p className="note">Данные из профиля подставлены автоматически, если были заполнены. Проверьте написание перед отправкой.</p>
        <div className="insurance-field-grid">
          {([['lastName','Фамилия'],['firstName','Имя'],['middleName','Отчество (при наличии)']] as const).map(([key,label])=>
            <label key={key}>{label}<input className="field" maxLength={90}
              required={key!=='middleName'} value={applicant[key]} data-insurance-field={key}
              aria-invalid={validationError?.key===key||undefined}
              aria-describedby={validationError?.key===key?'insurance-form-error':undefined}
              onChange={e=>{setApplicant(a=>({...a,[key]:e.target.value}));setValidationError(null);}}/>
              {validationError?.key===key&&<small className="insurance-field-inline-error">{validationError.message}</small>}
            </label>)}
        </div>
      </section>}
      {step===2&&<section className="card stack">
        <span ref={stepHeading} tabIndex={-1} className="insurance-step-title">03 · Что страхуем</span><h2>Грузовой автомобиль</h2>
        <label>Автомобиль из гаража (необязательно)
          <select className="field" value={selectedVehicleId} data-insurance-field="vehicle" onChange={e=>{setSelectedVehicleId(e.target.value);setConsent(false);}}>
            <option value="" disabled={driver}>{driver?'Выберите назначенный автомобиль':'Новый автомобиль — заполню данные ниже'}</option>
            {vehicles.data.map(v=><option key={v.id} value={v.id}>
              {[v.brand,v.model,v.year,v.plate,v.vin ? 'VIN '+String(v.vin).slice(-6) : ''].filter(Boolean).join(' · ')}
            </option>)}
          </select>
        </label>
        {!selectedVehicleId&&<p className="note">{driver?'Добавить автомобиль может только владелец парка. Обратитесь к нему.':'Заполните данные ниже. Система проверит совпадения и добавит автомобиль в гараж при отправке заявки.'}</p>}
        <p className="note">Данные выбранного автомобиля подставляются автоматически. Проверьте VIN и обязательные сведения.</p>
        <div className="insurance-field-grid">
          {VEHICLE_FIELDS.filter(([,label])=>label.endsWith('*')).map(([key,label])=><label key={key}>{label}
            <input className="field" value={truck[key]} maxLength={insuranceFieldLimits[key]} required={label.endsWith('*')}
              inputMode={key==='year'?'numeric':'text'} data-insurance-field={key}
              aria-invalid={validationError?.key===key||undefined}
              aria-describedby={validationError?.key===key?'insurance-form-error':undefined}
              onChange={e=>{fill(key,e.target.value);setValidationError(null);}} />
            {validationError?.key===key&&<small className="insurance-field-inline-error">{validationError.message}</small>}
          </label>)}
        </div>
        <button className="btn ghost" type="button" aria-expanded={showVehicleDetails} onClick={()=>setShowVehicleDetails(v=>!v)}>
          {showVehicleDetails?'Скрыть дополнительные сведения':'Дополнительные сведения об автомобиле'}
        </button>
        {showVehicleDetails&&<div className="insurance-field-grid">
          {VEHICLE_FIELDS.filter(([,label])=>!label.endsWith('*')).map(([key,label])=>
            <label key={key}>{label}<input className="field" value={truck[key]} maxLength={insuranceFieldLimits[key]} data-insurance-field={key}
              onChange={e=>fill(key,e.target.value)}/></label>)}
        </div>}
      </section>}
      {step===3&&<section className="card stack">
        <span ref={stepHeading} tabIndex={-1} className="insurance-step-title">04 · Дополнительно</span>
        <div className="card stack">
          <h3>Проверьте перед отправкой</h3>
          <p>Партнёр: {agentName} <button type="button" className="btn ghost small" onClick={()=>setStep(0)}>Изменить</button></p>
          <p>Страхователь: {[applicant.lastName,applicant.firstName,applicant.middleName].filter(Boolean).join(' ')} <button type="button" className="btn ghost small" onClick={()=>setStep(1)}>Изменить</button></p>
          <p>Автомобиль: {truck.brand} {truck.model} · {truck.year} · {truck.plate} <button type="button" className="btn ghost small" onClick={()=>setStep(2)}>Изменить</button></p>
        </div>
        <label>Комментарий или пожелания
          <textarea className="field" value={comment} maxLength={2000} onChange={e=>setComment(e.target.value)}
            placeholder="Тип полиса, особенности эксплуатации, вопросы для агента"/></label>
        <label className="agree"><input type="checkbox" required checked={consent}
          data-insurance-field="consent" aria-invalid={validationError?.key==='consent'||undefined}
          aria-describedby={validationError?.key==='consent'?'insurance-form-error':undefined}
          onChange={e=>{setConsent(e.target.checked);setValidationError(null);}}/><span>Согласен на передачу указанных ФИО и данных грузовика страховому партнёру «{agentName}» для обработки заявки. <a href="#/offer/privacy" target="_blank" rel="noopener noreferrer">Подробнее о данных (новая вкладка)</a></span></label>
        <button className="btn insurance-main-action" type="submit" disabled={busy||!agents.data.length}>
          Отправить заявку страховому агенту
        </button>
      </section>}
      {step<3&&<div className="insurance-wizard-actions">
        {step>0&&<button type="button" className="btn ghost" onClick={()=>{setValidationError(null);setStep(v=>v-1);}}>Назад</button>}
        <button type="button" className="btn insurance-main-action" disabled={step===0&&!agents.data.length} onClick={nextStep}>Продолжить</button>
      </div>}
      {step===3&&<button type="button" className="btn ghost" onClick={()=>{setValidationError(null);setStep(2);}}>Вернуться к автомобилю</button>}
      </fieldset>
    </form>}
  </main>;
}

function InsuranceStageTimeline({ stage, activeIndex }: { stage: string; activeIndex: number }) {
  return <div className="insurance-progress" role="list" aria-label="Путь страховой заявки">
    {INSURANCE_STAGES.map((step,i)=>
      <div className={i===activeIndex?'current':i<activeIndex?'complete':'upcoming'}
        key={step} role="listitem" aria-current={step===stage?'step':undefined}>
        <span aria-hidden="true">{i<activeIndex?'✓':i+1}</span>
        <span>{stepLabels[step]}</span>
      </div>)}
  </div>;
}

export function InsuranceThread({requestId}:{requestId:string}){
  const {me,mode}=useMe();
  return <InsuranceThreadForSession key={JSON.stringify([me?.id,mode,getSessionEpoch(),requestId])} requestId={requestId}/>;
}
function InsuranceThreadForSession({requestId}:{requestId:string}){
  const {me,mode}=useMe();const {busy,run}=useAction();
  const caseScope=(me?.id??'signed-out')+':'+requestId;
  const caseScopeRef=useRef(caseScope);
  caseScopeRef.current=caseScope;
  type ReadState={scope:string;status:'loading'|'ready'|'stale'|'denied'};
  const [readState,setReadState]=useState<ReadState>({scope:caseScope,status:'loading'});
  const readStateRef=useRef(readState);
  const readRevision=useRef(0);
  const source=useLoad<{scope:string;data:CaseData}>(async()=>{
    const revision=++readRevision.current;
    const mark=(status:ReadState['status'])=>{
      if(revision!==readRevision.current||caseScopeRef.current!==caseScope||epoch!==getSessionEpoch())return false;
      const next:ReadState={scope:caseScope,status};
      readStateRef.current=next;setReadState(next);return true;
    };
    mark('loading');
    try{
      const data=decodeCaseRead(await get<unknown>('/api/insurance/requests/'+requestId),requestId);
      mark('ready');return {scope:caseScope,data};
    }catch(error){
      const denied=error instanceof ApiError&&[401,403,404].includes(error.status);
      // A retry after a confirmed denial must never re-display the old case while loading.
      if(mark(denied?'denied':'stale')&&denied)source.setData(null);
      throw error;
    }
  },[caseScope],e=>(e.type==='connection_restored'&&e.reconnected!==false)||(e.type==='vehicle_service'&&e.requestId===requestId));
  const readReady=readState.scope===caseScope&&readState.status==='ready'&&!source.error;
  const readLoading=readState.scope!==caseScope||readState.status==='loading';
  const epoch=getSessionEpoch();
  const canWrite=()=>epoch===getSessionEpoch()&&caseScopeRef.current===caseScope&&readStateRef.current.scope===caseScope&&readStateRef.current.status==='ready';
  const offerLock=useRef(false);
  const downloadLock=useRef(false);
  const [downloading,setDownloading]=useState(false);
  const [message,setMessage]=useState('');
  const [pendingMessage,setPendingMessage]=useState<{scope:string;key:string;text:string}|null>(null);
  const [savedPending,setSavedPending]=useState<{scope:string;value:InsurancePending|null}>(()=>({scope:caseScope,value:readInsurancePending(caseScope)}));
  const memoryPending=pendingMessage?.scope===caseScope?pendingMessage:null;
  const recovery=savedPending.scope===caseScope?savedPending.value:null;
  const [messageNotice,setMessageNotice]=useState('');
  const messageLock=useRef(false);
  const messageMounted=useRef(true);
  useEffect(()=>{messageMounted.current=true;return()=>{messageMounted.current=false;};},[]);
  const [chatExpanded,setChatExpanded]=useState(false);
  const [drafts,setDrafts]=useState([{company:'',product:'',price:'',description:'',coverage:''}]);
  const [choice,setChoice]=useState('');
  const [expiresOn,setExpiresOn]=useState('');
  const [pdf,setPdf]=useState<File|null>(null);
  const threadRef=useRef<HTMLElement>(null);
  const nextStatusRef=useRef<HTMLElement>(null);
  const [acceptFocus,setAcceptFocus]=useState<{scope:string;stage:string}|null>(null);
  const policyFileRef=useRef<HTMLInputElement>(null);
  const [actionError,setActionError]=useState<{scope:'offers'|'policy'|'download';message:string}|null>(null);
  const reportActionError=(scope:'offers'|'policy'|'download',message:string,selector?:string)=>{
    setActionError({scope,message});
    if(selector)threadRef.current?.querySelector<HTMLElement>(selector)?.focus();
  };
  // Router may reuse this component for another case: never carry private
  // message, offer selection or PDF from the previous request.
  useEffect(()=>{
    setMessage('');setPendingMessage(null);setSavedPending({scope:caseScope,value:readInsurancePending(caseScope)});setMessageNotice('');setChatExpanded(false);
    setDrafts([{company:'',product:'',price:'',description:'',coverage:''}]);
    setChoice('');setExpiresOn('');setPdf(null);setActionError(null);setAcceptFocus(null);
    if(policyFileRef.current)policyFileRef.current.value='';
  },[caseScope]);
  const d=source.data?.scope===caseScope&&readState.status!=='denied'?source.data.data:null,r=d?.request;
  useEffect(()=>{
    const key=memoryPending?.key??recovery?.key;
    if(readReady&&key&&d?.messages.some(m=>m.sender==='you'&&m.request_key===key&&(!memoryPending||m.body===memoryPending.text))){
      clearInsurancePending(caseScope,key);
      setMessage('');setPendingMessage(null);setSavedPending({scope:caseScope,value:null});
      setMessageNotice('Отправка подтверждена в переписке.');
    }
  },[caseScope,d,memoryPending,recovery,readReady]);
  const stage=r?.insurance_stage||'';
  useEffect(()=>{
    if(acceptFocus?.scope!==caseScope||acceptFocus.stage!==stage)return;
    const target=nextStatusRef.current;
    if(target&&document.activeElement===document.body)target.focus();
    setAcceptFocus(null);
  },[acceptFocus,caseScope,stage]);
  const selected=d?.proposals.find(p=>p.id===r?.insurance_choice_id);
  const currentChoice=availableInsuranceChoice(choice,d?.proposals??[]);
  const choiceLock=useRef(false);
  const [choicePending,setChoicePending]=useState('');
  useEffect(()=>{if(d&&choice&&!currentChoice)setChoice('');},[d,choice,currentChoice]);
  useEffect(()=>{setChoicePending('');choiceLock.current=false;},[caseScope]);
  const isAgent=!!d?.isPartner;
  // The backend deliberately lets staff READ a dossier, but only the applicant
  // and assigned partner may SEND messages. Keep UI actions consistent with ACL.
  const isStaffViewer=!!d&&!d.isClient&&!d.isPartner;
  const isClosed=['cancelled','rejected'].includes(r?.status??'');
  const canSendMessage=!!d&&(d.isClient||d.isPartner)&&!isClosed;
  const partnerReturn=insuranceReturnRoute(insuranceReturnScope(me?.id,mode),requestId);
  const backHref=isStaffViewer?(me?.roles.includes('admin')?'#/admin/section/vehicleServices':'#/moderation')
    :isAgent?partnerReturn:'#/garage';
  const fromNotice=cameFromNotice(noticeReturnScope(me?.id??'guest',getSessionEpoch()));
  const backLabel=isStaffViewer?'К страховым обращениям':isAgent?(partnerReturn==='#/insurance/chats'?'К списку чатов':'К списку страховых заявок'):'Мой гараж';
  const status=insurancePresentation(stage,r?.status,isAgent?'partner':'client');
  const activeIndex=insuranceStepIndex(stage);
  const notify=()=>source.reload();
  const send=async()=>{
    const m=message.trim();if(!m||!canSendMessage||!canWrite()||busy||messageLock.current)return;
    const epoch=getSessionEpoch(),current=()=>messageMounted.current&&epoch===getSessionEpoch()&&caseScopeRef.current===caseScope;
    let exact=memoryPending;
    let hasPersistent=!!recovery;
    let definitive=false;
    messageLock.current=true;
    try{
      if(!exact&&recovery){
        const hash=await insuranceMessageHash(recovery.key,m);
        if(!current())return;
        if(hash!==recovery.hash){
          setMessageNotice('Для повтора укажите исходный текст. Изменённое сообщение не отправлено.');return;
        }
        exact={scope:caseScope,key:recovery.key,text:m};
      }else if(!exact){
        const bytes=crypto.getRandomValues(new Uint8Array(16));
        bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
        const hex=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
        const key=[hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
        exact={scope:caseScope,key,text:m};
        try{
          const next={key,hash:await insuranceMessageHash(key,m)};
          if(!current())return;
          keepInsurancePending(caseScope,next);hasPersistent=true;setSavedPending({scope:caseScope,value:next});
        }catch{/* old webviews keep their existing in-page retry */}
      }
      const attempt=exact;
      if(!current()||!canWrite())return;
      messageLock.current=true;setPendingMessage(attempt);setMessageNotice('Проверяем отправку сообщения.');
      const result=await run(async()=>{
        try{return await post('/api/insurance/requests/'+requestId+'/messages',{message:attempt.text,requestKey:attempt.key});}
        catch(e){definitive=e instanceof ApiError&&e.status===400;throw e;}
      },null);
      if(!current())return;
      if(definitive){
        clearInsurancePending(caseScope,attempt.key);
        setPendingMessage(null);setSavedPending({scope:caseScope,value:null});setMessageNotice('Сообщение отклонено. Исправьте текст или проверьте состояние заявки.');
      }else if(result?.request_key===attempt.key&&result.body===attempt.text){
        setMessageNotice('Сервер сохранил сообщение. Сверяем переписку.');
      }else setMessageNotice(hasPersistent?'Ответ не подтверждён. Сверяем переписку; повтор использует тот же ключ.':
        'Ответ не подтверждён. Сверьте переписку; не обновляйте страницу до проверки.');
      await notify();
    }catch{if(current())setMessageNotice('Не удалось проверить исходную попытку. Сверьте переписку без отправки.');}
    finally{messageLock.current=false;}
  };
  const publish=async()=>{
    if(!canWrite()||offerLock.current)return;
    const data=drafts.map(o=>({company:o.company.trim(),product:o.product.trim(),
      premiumKopecks:quoteKopecks(o.price),
      description:o.description.trim(),coverage:o.coverage.trim()}));
    const invalid=data.findIndex(o=>!o.company||!o.product||!Number.isInteger(o.premiumKopecks)||o.premiumKopecks<=0);
    if(invalid!==-1){
      const offer=data[invalid];
      const key=!offer.company?'company':!offer.product?'product':'price';
      reportActionError('offers','Предложение '+(invalid+1)+': укажите компанию, продукт и стоимость от 0,01 до 10 000 000 ₽ (не более двух знаков после запятой).',
        '[data-insurance-offer-field="'+invalid+'-'+key+'"]');
      return;
    }
    setActionError(null);
    offerLock.current=true;
    try{
      await run(()=>post('/api/insurance/requests/'+requestId+'/offers',{offers:data}),'Предложения отправлены клиенту');
      if(caseScopeRef.current===caseScope)await notify();
    }finally{offerLock.current=false;}
  };
  const upload=async()=>{
    if(!canWrite())return;
    const file=pdf;
    if(!futurePolicyExpiry(expiresOn)){
      reportActionError('policy','Укажите корректную будущую дату окончания полиса.',
        '[data-insurance-policy-field="date"]');
      return;
    }
    // Android document pickers may return a PDF with an empty MIME type.
    // The backend verifies the actual %PDF- header; do not accept a known bad MIME.
    if(!file||!(file.type==='application/pdf'||(!file.type&&/\.pdf$/i.test(file.name)))||
      file.size>4*1024*1024||file.size<100){
      reportActionError('policy','Прикрепите действительный PDF размером от 100 байт до 4 МБ.',
        '[data-insurance-policy-field="file"]');
      return;
    }
    setActionError(null);
    const v=await run(async()=>{
      // A FileReader failure must pass through useAction's error handling.
      // The selected file remains in place for a manual retry.
      const fileDataUrl=await new Promise<string>((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(String(reader.result));
        reader.onerror=()=>reject(reader.error??new Error('Ошибка чтения PDF'));
        reader.onabort=()=>reject(new Error('Чтение PDF отменено'));
        reader.readAsDataURL(file);
      });
      // FileReader may emit data:application/octet-stream;base64,... for an
      // Android-picked PDF with empty MIME. Server expects an exact PDF
      // Data URL and independently validates the real %PDF- bytes.
      if(!/^data:[^;,]*;base64,/.test(fileDataUrl))
        throw new Error('Не удалось прочитать PDF');
      const dataUrl=fileDataUrl.replace(/^data:[^;,]*;base64,/,'data:application/pdf;base64,');
      return post('/api/insurance/requests/'+requestId+'/policy',{
        dataUrl,fileName:file.name,expiresOn});
    },'Готовый PDF отправлен клиенту');
    if(caseScopeRef.current===caseScope){if(v){setPdf(null);if(policyFileRef.current)policyFileRef.current.value='';}void notify();}
  };
  const download=async()=>{
    if(downloadLock.current)return;
    downloadLock.current=true;
    setDownloading(true);
    setActionError(null);
    try{
      // Guarded private-blob transport checks sandbox origin and account
      // continuity both before and after reading PDF bytes.
      const url=await authedImage('/api/insurance/requests/'+requestId+'/policy',{
        allowedMimeTypes:['application/pdf']});
      const link=document.createElement('a');
      link.href=url;link.download='insurance-policy.pdf';
      document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }catch(e){
      reportActionError('download',e instanceof Error&&e.message.includes('Сессия изменилась')
        ?'Сессия изменилась. Войдите заново и откройте полис.'
        :'Не удалось скачать PDF. Проверьте интернет и повторите.');
    }finally{downloadLock.current=false;setDownloading(false);}
  };
  const updateDraft=(i:number,key:string,value:string)=>setDrafts(prev=>prev.map((q,n)=>n===i?{...q,[key]:value}:q));
  return <main ref={threadRef} className="insurance-workflow stack">
    <a className="insurance-back" href={fromNotice?'#/notifications':backHref} onClick={e=>{
      if(!fromNotice||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||e.button!==0)return;
      e.preventDefault();history.back();
    }}>← {fromNotice?'К уведомлениям':backLabel}</a>
    {!readReady&&<section className="card stack" role="status">
      <b>{readLoading?'Сверяем состояние заявки…':'Не удалось подтвердить актуальное состояние заявки'}</b>
      {!readLoading&&<><p className="note">{d?'Показан последний полученный снимок. Этап и количество сообщений могут измениться.':'Данные заявки пока недоступны.'} Действия недоступны до успешной сверки.</p>
        <button type="button" className="btn ghost" disabled={busy} onClick={()=>void source.reload()}>Повторить чтение заявки</button></>}
    </section>}
    {d&&
    <>
      <section className="insurance-workflow-hero">
        <span>TRAKSOS · СТРАХОВАЯ ПЕРЕПИСКА</span>
        <h1>{r?.brand} {r?.model} · {r?.plate}</h1>
        <div className={'insurance-live-status tone-'+status.tone} aria-live="polite">
          <span className="insurance-live-orb" aria-hidden="true">{status.tone==='done'?'✓':status.tone==='action'?'!':'◉'}</span>
          <div className="insurance-live-copy">
            <span className="insurance-live-kicker">ТЕКУЩИЙ ЭТАП · {isStaffViewer?'ПРОСМОТР СОТРУДНИКА':isAgent?'КАБИНЕТ СТРАХОВЩИКА':'МОЯ СТРАХОВКА'}</span>
            <strong ref={nextStatusRef} tabIndex={-1}>{status.label}</strong>
            <p>{status.detail}</p>
            {!isStaffViewer&&<span className="insurance-live-next">{status.next}</span>}
          </div>
        </div>
        <p className="insurance-hero-footnote">Страховой агент: {r?.agent_name||'назначенный партнёр'} · Все предложения, уточнения и полис находятся в этом деле. Расчёт и выпуск полиса пока выполняются вручную.</p>
      </section>
      {isAgent&&d.isPartner&&r?.insurance_details&&<details className="card insurance-applicant-dossier">
        <summary className="insurance-dossier-toggle">
          <span className="insurance-dossier-symbol" aria-hidden="true">▤</span>
          <span><span className="insurance-step-title">ДАННЫЕ ЗАЯВИТЕЛЯ</span>
            <strong>Анкета для оформления</strong>
            <small>ФИО, VIN и сведения о грузовике · открыть досье</small>
          </span>
          <span className="insurance-dossier-chevron" aria-hidden="true">⌄</span>
        </summary>
        <div className="insurance-field-grid">
          <div><b>Страхователь</b><p>{[
            r.insurance_details.applicant?.lastName,r.insurance_details.applicant?.firstName,
            r.insurance_details.applicant?.middleName].filter(Boolean).join(' ')}</p></div>
          {Object.entries(r.insurance_details.vehicle??{}).filter(([,v])=>!!v).map(([key,value])=>
            <div key={key}><b>{VEHICLE_FIELDS.find(([k])=>k===key)?.[1]||key}</b>
              <p>{String(value)}</p></div>)}
        </div>
      </details>}
      <div className="insurance-conversation">
        <section className="insurance-conversation-feed card stack" aria-label="Страховая сделка">
          {d.proposals.length>0&&<div className="insurance-offers">
            <h3>Предложения страховых компаний · {d.proposals.length}</h3>
            <p className="note">Окончательные условия и цена уточняются агентом перед выдачей полиса.</p>
            <p className="note">Лимиты, франшиза, исключения и срок могут быть в описании; уточните недостающие условия у агента.</p>
            <div className="insurance-offer-grid">
              {d.proposals.map((o,i)=><div className={'insurance-offer '+(choice===o.id||r?.insurance_choice_id===o.id?'chosen':'')} key={o.id}>
                <span>Вариант {i+1}</span><h3>{o.company}</h3><b>{o.product}</b>
                <strong>{rub(o.premium_kopecks)}</strong>
                <p>Покрытие / условия: {typeof o.coverage==='string'&&o.coverage.trim()?o.coverage:'отдельно не указаны'}</p>{o.description&&<small>{o.description}</small>}
                {d.isClient&&stage==='offers_sent'&&
                  <button className="btn ghost small" type="button" disabled={busy||!readReady||!!choicePending} onClick={()=>{if(canWrite()&&!choiceLock.current)setChoice(o.id);}}
                    aria-pressed={currentChoice===o.id}>{choice===o.id?'✓ Выбрано':'Выбрать'}</button>}
                {r?.insurance_choice_id===o.id&&<span className="pill good">Выбран клиентом</span>}
              </div>)}
            </div>
            {d.isClient&&stage==='offers_sent'&&
              <button className="btn" disabled={busy||!readReady||!currentChoice||!!choicePending} type="button"
                onClick={async()=>{
                  if(!canWrite()||choiceLock.current||!currentChoice)return;
                  choiceLock.current=true;setChoicePending(currentChoice);
                  try{await run(()=>post('/api/insurance/requests/'+requestId+'/choose',
                    {proposalId:currentChoice}),'Выбор отправлен страховому агенту');if(caseScopeRef.current===caseScope)await source.reload();}
                  finally{choiceLock.current=false;}
                }}>Оформить выбранный вариант</button>}
            {choicePending&&stage==='offers_sent'&&<div className="stack"><p role="status">Проверяем выбор: {d.proposals.find(p=>p.id===choicePending)?.company??'ранее выбранное предложение'}. Не отправляйте другой вариант до сверки.</p><button className="btn ghost" disabled={busy} onClick={()=>void source.reload()}>Проверить состояние</button>{readReady&&!busy&&<button className="btn ghost" onClick={()=>{if(confirm('Сверили текущее состояние? Разрешить отдельный выбор?'))setChoicePending('');}}>Разрешить новый выбор после сверки</button>}</div>}
          </div>}
          {d.hasPolicy&&<div className="insurance-policy">
            <b>✓ Готовый страховой полис</b>
            <span>Агент прикрепил итоговый PDF. Документ доступен в этой переписке.</span>
            <button type="button" className="btn" disabled={!readReady||downloading} onClick={()=>{if(canWrite())void download();}}>{downloading?'Скачиваем PDF…':'Скачать PDF-полис'}</button>
            {actionError?.scope==='download'&&
              <div className="insurance-validation-alert" role="alert">{actionError.message}</div>}
          </div>}
          <section className="insurance-chat-panel stack" aria-label="Уточнения по заявке">
            <button type="button" className="btn ghost" aria-expanded={chatExpanded}
              onClick={()=>setChatExpanded(v=>!v)}>
              {chatExpanded?'Скрыть переписку':'Показать переписку'} · {d.messages.length}{!readReady?' (не сверено)':''}
            </button>
            {chatExpanded&&<>
              {d.messages.length===0&&<div className="empty">Сообщений пока нет.</div>}
              {d.messages.map(m=><div key={m.id} className={'insurance-message '+(m.sender==='you'?'mine':'')}>
                <small>{m.sender==='you'?'Вы':m.sender==='agent'?'Страховой агент':m.sender==='client'?'Клиент':'Система'} · {fmtTime(m.created_at)}</small>
                <div>{m.body}</div>
              </div>)}
            </>}
          </section>
          {canSendMessage?<div className="insurance-chat-editor">
            <label>Сообщение агенту / клиенту
              {/* Continue the local draft during a same-case read; sending still requires readReady. */}
              <textarea className="field" maxLength={2000} rows={3} value={message} disabled={busy||(!readReady&&!readLoading)||!!memoryPending}
                onChange={e=>setMessage(e.target.value)}
                placeholder="Уточнить сведения, запросить документы или ответить…" /></label>
            <button type="button" className="btn small insurance-send-message" disabled={busy||!readReady||!message.trim()}
              onClick={send}>{memoryPending||recovery?'Повторить ту же отправку':'Отправить сообщение'}</button>
            {(messageNotice||recovery)&&<p role="status">{messageNotice||'Есть неподтверждённая отправка. Сначала сверьте переписку; повтор возможен только с исходным текстом.'}</p>}
            {(memoryPending||recovery)&&!busy&&<button type="button" className="btn ghost small" onClick={()=>void source.reload()}>Сверить переписку без отправки</button>}
          </div>:<div className="note" role="status">
            {isStaffViewer?'Только просмотр: отправлять сообщения могут заявитель и назначенный страховой агент.'
              :'Заявка закрыта. История переписки доступна только для чтения.'}
          </div>}
        </section>
        <aside className="insurance-conversation-tools stack">
          <section className="card stack insurance-desktop-stage-map">
            <span className="insurance-step-title">ЭТАП ЗАЯВКИ</span><h3>{insuranceStatus(stage)}</h3>
            <InsuranceStageTimeline stage={stage} activeIndex={activeIndex}/>
          </section>
          <details className="card insurance-mobile-stage-map">
            <summary className="insurance-mobile-stage-summary">
              <span className="insurance-mobile-stage-copy">
                <span className="insurance-step-title">ПУТЬ СТРАХОВОЙ ЗАЯВКИ</span>
                <strong>{activeIndex>=0?`Этап ${activeIndex+1} из ${INSURANCE_STAGES.length}`:'Этап уточняется'} · {insuranceStatus(stage)}</strong>
                <small>Показать все этапы и дальнейшие шаги</small>
                <span className="insurance-mobile-stage-progress" aria-hidden="true">
                  {INSURANCE_STAGES.map((step,i)=><span key={step} className={
                    i===activeIndex?'current':i<activeIndex?'complete':'upcoming'}/>)}
                </span>
              </span>
              <span className="insurance-mobile-stage-chevron" aria-hidden="true">⌄</span>
            </summary>
            <div className="insurance-mobile-stage-expanded">
              <InsuranceStageTimeline stage={stage} activeIndex={activeIndex}/>
            </div>
          </details>
          {isAgent&&['received','selected'].includes(stage)&&<section className="card stack">
            <b>Следующий шаг</b>
            <p className="note">{stage==='received'?'Вы получили заявку. Примите её для подготовки предложений.':
              'Клиент выбрал вариант. Примите его в работу и оформите полис у страховой компании.'}</p>
            <button className="btn" type="button" disabled={busy||!readReady}
              onClick={async()=>{
                if(!canWrite())return;
                const nextStage=stage==='received'?'preparing':'processing';
                const v=await run(()=>post('/api/insurance/requests/'+requestId+'/accept'),'Принято в работу');
                if(caseScopeRef.current===caseScope){if(v)setAcceptFocus({scope:caseScope,stage:nextStage});void notify();}
              }}>Принять в работу</button>
          </section>}
          {isAgent&&stage==='preparing'&&<section className="card stack">
            <b>Предложения от страховых компаний</b>
            <p className="note">Можно отправить от 1 до 20 вариантов. Расчёт проводится агентом вне TrakSOS.</p>
            {actionError?.scope==='offers'&&
              <div className="insurance-validation-alert" role="alert">{actionError.message}</div>}
            {drafts.map((o,i)=><div className="insurance-quote-editor stack" key={i}>
              <b>Предложение {i+1}</b>
              {([['company','Страховая компания'],['product','Название полиса'],['price','Стоимость, ₽'],
                ['coverage','Покрытие / условия'],['description','Примечание']] as const).map(([key,label])=>
                <label key={key}>{label}<input className="field" value={o[key]}
                  disabled={busy||!readReady} inputMode={key==='price'?'decimal':'text'} maxLength={key==='price'?16:240}
                  data-insurance-offer-field={i+'-'+key}
                  aria-invalid={actionError?.scope==='offers'&&
                    ((!o.company.trim()&&key==='company')||(!o.product.trim()&&key==='product')||
                    (key==='price'&&!Number.isFinite(quoteKopecks(o.price))))||undefined}
                  onChange={e=>{if(offerLock.current||!canWrite())return;updateDraft(i,key,e.target.value);setActionError(null);}}/></label>)}
              {drafts.length>1&&<button type="button" className="btn ghost small" disabled={busy||!readReady}
                onClick={()=>{if(!offerLock.current&&canWrite())setDrafts(old=>old.filter((_,n)=>n!==i));}}>Удалить вариант</button>}
            </div>)}
            {drafts.length<20&&<button className="btn ghost" type="button" disabled={busy||!readReady} onClick={()=>{
              if(!offerLock.current&&canWrite())setDrafts(old=>[...old,{company:'',product:'',price:'',description:'',coverage:''}]);}}>+ Ещё предложение</button>}
            <button className="btn" disabled={busy||!readReady} type="button" onClick={publish}>Отправить {drafts.length} предложений клиенту</button>
          </section>}
          {isAgent&&stage==='processing'&&<section className="card stack">
            <b>Отправить готовый полис</b>
            <p className="note">Оформите полис у страховой компании и прикрепите полученный PDF. Файл до 4 МБ хранится в защищённом виде.</p>
            <label>Дата окончания действия<input type="date" className="field" value={expiresOn}
              data-insurance-policy-field="date" aria-invalid={actionError?.scope==='policy'&&!futurePolicyExpiry(expiresOn)||undefined} onChange={e=>{setExpiresOn(e.target.value);setActionError(null);}}/></label>
            <label>Файл PDF<input ref={policyFileRef} type="file" accept="application/pdf,.pdf" className="field"
              data-insurance-policy-field="file" onChange={e=>{setPdf(e.target.files?.[0]??null);setActionError(null);}}/></label>
            <button className="btn" type="button" disabled={busy||!readReady} onClick={upload}>
              Отправить готовый полис клиенту</button>
            {actionError?.scope==='policy'&&
              <div className="insurance-validation-alert" role="alert">{actionError.message}</div>}
          </section>}
        </aside>
      </div>
    </>}
  </main>;
}
