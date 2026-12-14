// Кабинет партнёра-страховщика: только назначенные администратором страховые заявки.
import {inspectionRecordedTime} from './warrantyCourierQa20261210.ts';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get, patch, fmtTime, onEvent } from '../api.ts';
import {offerRequired} from './offerConsentEvents.ts';
import {inspectionTermsAccepted,inspectionConsentRefusal} from './inspectionDetailRecovery20261211.ts';
import { useAction, useMe, useRoute } from '../ui.tsx';
import { insurancePresentation, insuranceQueueGroup, inspectionStatusLabel, partnerCaseDisplayNumber } from '../insurancePresentation.ts';
import {queuePath,readQueueForPath,pageCount,type ServiceQueuePage} from '../serviceQueuePage.ts';
import {ServiceQueueSearch} from './serviceQueueSearch.tsx';
import {PartnerQueueNavigation,useQueuePageFocus,useReturnedQueueFocus,type QueueReturnFocus} from './partnerQueueNavigation20261210.tsx';
import {inspectionReturn,inspectionStageLabels,inspectionNoteValid,type InspectionListRoute} from '../inspectionListReturn.ts';
import {insuranceReturnScope,rememberInsuranceReturn,takeInsuranceReturn,type InsuranceListRoute} from '../insuranceListReturn.ts';

import {useExplicitQueueRetry} from './explicitQueueRetry20261213.ts';
import {useDetailRetryFocus} from './detailRetryFocus20261212.ts';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';

function onPartnerRowFocus(e:React.FocusEvent<HTMLElement>){
  if(e.target instanceof HTMLElement&&e.target.closest('[data-partner-refresh-row]'))keepQueueControlVisible(e.target);
}

const labels: Record<string, string> = {
  sent_to_partner: 'Ждёт оформления', completed: 'Полис оформлен', rejected: 'Отказ',
};

type PartnerResource<T>={scope:string;data:T|null;error:string;loading:boolean};

/** Partner documents and finance must never survive an account/role switch.
 * A late HTTP response from the previous session is explicitly discarded.
 * Failed reads replace, rather than reuse, an older privileged result. */
function usePartnerResource<T>(path:string,scope:string,enabled=true,live=false,
  queueHost?:{readonly current:HTMLElement|null}) {
  const queuePath=path.startsWith('/api/insurer/requests/page?')||path.startsWith('/api/insurer/inspections/page?');
  const retainRetry=path.startsWith('/api/insurer/inspections/')&&!queuePath;
  const retainOnBackground=path.startsWith('/api/insurer/requests/page?')||(queuePath&&!!queueHost);
  const [version,setVersion]=useState({n:0,background:false});
  const [state,setState]=useState<PartnerResource<T>>({
    scope:'',data:null,error:'',loading:true,
  });
  const serial=useRef(0);
  const pendingFocus=useRef<{scope:string;element:HTMLElement;failed:boolean}|null>(null);
  const detailFocus=useRef<{scope:string;id:string;start:number;end:number;direction:'forward'|'backward'|'none'}|null>(null);
  useLayoutEffect(()=>{
    const saved=detailFocus.current;
    if(!saved)return;
    if(!enabled||saved.scope!==scope){detailFocus.current=null;return;}
    if(state.scope!==scope||state.loading)return;
    detailFocus.current=null;
    if(state.error||!state.data||document.activeElement!==document.body)return;
    const field=document.getElementById(saved.id);
    if(field instanceof HTMLTextAreaElement&&!field.disabled){
      field.focus({preventScroll:true});
      field.setSelectionRange(saved.start,saved.end,saved.direction);
    }
  },[state,scope,enabled]);
  useLayoutEffect(()=>{
    const previous=pendingFocus.current;
    pendingFocus.current=null;
    if(!previous||!enabled||previous.scope!==scope||document.activeElement!==document.body)return;
    if(previous.element.isConnected){
      previous.element.focus({preventScroll:true});
      return;
    }
    const host=queueHost?.current;
    const target=host?.querySelector<HTMLElement>(previous.failed?'[data-partner-refresh-retry]':'[data-partner-refresh-summary]');
    if(target){
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'center',behavior:'instant'});
    }
  },[state,scope,enabled,queueHost]);
  useLayoutEffect(()=>{
    const host=queueHost?.current,active=document.activeElement;
    if(enabled&&host&&active instanceof HTMLElement&&host.contains(active)&&active.closest('[data-partner-refresh-row]'))
      keepQueueControlVisible(active);
  },[state,scope,enabled,queueHost]);
  const scopeRef=useRef(scope);
  scopeRef.current=scope;
  const reload=()=>setVersion(v=>({n:v.n+1,background:false}));
  useEffect(()=>{
    const request=++serial.current;
    const currentScope=scope;
    const active=document.activeElement;
    // Capture only selection offsets for the current authorized detail, never a private snapshot.
    if(enabled&&version.background&&path.startsWith('/api/insurer/inspections/')&&!queuePath&&
      active instanceof HTMLTextAreaElement&&active.id==='inspection-note-'+decodeURIComponent(path.split('/').at(-1)??'')){
      detailFocus.current={scope:currentScope,id:active.id,start:active.selectionStart,end:active.selectionEnd,direction:active.selectionDirection};
    }else if(!version.background||detailFocus.current?.scope!==currentScope)detailFocus.current=null;
    setState(previous=>({scope:currentScope,
      data:enabled&&version.background&&retainOnBackground&&previous.scope===currentScope?previous.data:null,
      error:enabled&&retainRetry&&!version.background&&previous.scope===currentScope?previous.error:'',loading:enabled}));
    if(!enabled)return ()=>{serial.current++;};
    const rememberBackgroundFocus=(failed:boolean)=>{
      if(!version.background||!queuePath)return;
      const active=document.activeElement;
      if(!(active instanceof HTMLElement)||active===document.body)return;
      if(queueHost){
        if(!queueHost.current?.contains(active)||!active.closest('[data-partner-refresh-row]'))return;
      }else if(failed||!retainOnBackground)return;
      pendingFocus.current={scope:currentScope,element:active,failed};
    };
    get<T>(path).then(data=>{
      if(serial.current!==request||scopeRef.current!==currentScope)return;
      if(data==null || (path==='/api/insurer/finance'
          ? !(Array.isArray((data as any).entries)&&Array.isArray((data as any).totals))
          : path.startsWith('/api/insurer/requests/page?')||path.startsWith('/api/insurer/inspections/page?') ? !readQueueForPath(data,path)
          : path.startsWith('/api/insurer/inspections/') ? !(typeof data==='object' && (data as any).kind==='inspection' && (data as any).id===decodeURIComponent(path.split('/').at(-1)??'')) : !Array.isArray(data)))
        throw new Error('Некорректный ответ от сервера');
      rememberBackgroundFocus(false);
      setState({scope:currentScope,data,error:'',loading:false});
    }).catch(e=>{
      if(serial.current!==request||scopeRef.current!==currentScope)return;
      rememberBackgroundFocus(true);
      setState({scope:currentScope,data:null,
        error:e instanceof Error?e.message:'Не удалось получить сведения',loading:false});
    });
    return ()=>{serial.current++;};
  },[path,scope,enabled,version,queueHost,queuePath,retainOnBackground,retainRetry]);
  useEffect(()=>{
    if(!live||!enabled)return;
    // The lists still listen to all cases. An open inspection must not replace
    // its form because another case was assigned to the same partner.
    const inspectionId=retainRetry?decodeURIComponent(path.split('/').at(-1)??''):null;
    return onEvent(e=>{
      // The active queue already makes its initial GET. A delayed first socket
      // open must not take away the retry control; an actual reconnect still refreshes.
      if(e.type==='connection_restored'&&e.reconnected===false&&queuePath)return;
      if(e.type==='connection_restored'||(e.type==='vehicle_service'&&
        (!inspectionId||e.requestId==null||String(e.requestId)===inspectionId)))
        setVersion(v=>({n:v.n+1,background:true}));
    });
  },[live,enabled,scope,path,queuePath,retainRetry]);
  const current=state.scope===scope?state:null;
  return {data:enabled?current?.data??null:null,error:enabled?current?.error??'':'',
    loading:enabled?current?.loading??true:false,reload};
}

function futureDate(value:string):boolean {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const day=new Date(value+'T00:00:00Z');
  return Number.isFinite(day.getTime())&&day.toISOString().slice(0,10)===value
    &&value>new Date().toISOString().slice(0,10);
}
/** Chat entry always resolves to a real assigned insurance case, never a
 * generic or cross-partner inbox. The thread owns messages and permissions. */
const insurerChatMoscowTime=new Intl.DateTimeFormat('ru-RU',{
  timeZone:'Europe/Moscow',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',
});
export function InsurerChats() {
  const {me,mode}=useMe();
  const allowed=!!me?.roles.includes('insurer');
  const identity=(me?.id??'signed-out')+':'+mode+':insurer-chats';
  const returnScope=insuranceReturnScope(me?.id,mode);
  const [selection,setSelection]=useState({identity:'',page:1,search:'',view:'all' as 'all'|'active'|'history'});
  const [returnFocus,setReturnFocus]=useState<QueueReturnFocus|null>(null);
  useEffect(()=>{
    const saved=takeInsuranceReturn(returnScope,'#/insurance/chats');
    const view=saved?.filter==='active'||saved?.filter==='history'?saved.filter:'all';
    setSelection({identity,page:saved?.page??1,search:saved?.search??'',view});
    setReturnFocus(saved?{
      key:identity+':'+queuePath('/api/insurer/requests',view,saved.page,saved.search),
      href:'#/insurance/request/'+encodeURIComponent(saved.caseId),
    }:null);
  },[identity,returnScope]);
  const ready=selection.identity===identity;
  const selected=ready?selection:{identity,page:1,search:'',view:'all' as const};
  const url=queuePath('/api/insurer/requests',selected.view,selected.page,selected.search);
  const queueHost=useRef<HTMLElement>(null);
  const q=usePartnerResource<ServiceQueuePage<any>>(url,identity+':'+url,allowed&&ready,true,queueHost);
  const data=readQueueForPath<any>(q.data,url);
  const chats=data?.items??null;
  const count=data?(selected.view==='all'?data.active+data.history:selected.view==='active'?data.active:data.history):0;
  const pages=data?pageCount(count,data.pageSize):null;
  const outOfRange=pages!==null&&selected.page>pages;
  useReturnedQueueFocus(queueHost,returnFocus,identity+':'+url,allowed&&ready&&!!data&&!q.loading,()=>setReturnFocus(null));
  const pageFocus=useQueuePageFocus(identity+':'+selected.view+':'+selected.search,selected.page,!!data&&!q.loading);
  return <main ref={queueHost} onFocusCapture={onPartnerRowFocus} className="and19-chats and19-workspace and20-insurer-chats">
    <h1 tabIndex={-1} data-partner-refresh-summary data-queue-return-heading>Чаты по страховым делам</h1>
    <p>Уточнения и документы хранятся внутри соответствующей заявки.</p>
    {allowed&&ready&&<><ServiceQueueSearch key={identity} partnerFocus label="Найти страховое дело" placeholder="Номер дела или ТС" hint="Можно искать по номеру дела или его началу, марке, модели или госномеру." value={selected.search}
      onSearch={search=>setSelection({...selected,search,page:1})}/>
    <div className="row partner-queue-filters" role="group" aria-label="Фильтр чатов">
      {([['all','Все'],['active','Активные'],['history','История']] as const).map(([view,label])=>
        <button key={view} type="button" className="chip" aria-pressed={selected.view===view}
          onClick={()=>setSelection({...selected,view,page:1})}>{label}</button>)}
    </div></>}
    {allowed&&ready&&<PartnerQueueNavigation label="Страницы чатов" page={selected.page} pages={pages} total={data?count:null}
      status={pageFocus.status} move={(page,origin)=>{pageFocus.remember(page,origin);setSelection({...selected,page});}}/>}
    {!chats&&<div className="and19-panel" role={q.error?'alert':'status'}>{q.error
      ? <>Не удалось открыть переписку: {q.error}
        <button type="button" className="btn ghost small" data-partner-refresh-retry onClick={e=>{pageFocus.remember(selected.page,e.currentTarget);q.reload();}}>Повторить загрузку чатов</button></>
      : allowed?'Загружаем назначенные дела…':'Страховые дела доступны назначенному страховому партнёру.'}</div>}
    {!outOfRange&&chats?.length===0&&<div className="and19-panel">{!selected.search&&selected.view==='all'&&count===0?'Назначенных страховых дел пока нет.':'По выбранным условиям дел нет.'}</div>}
    {q.loading&&chats&&<p className="note" role="status">Обновляем список чатов…</p>}
    {!outOfRange&&chats?.map(r=>{const created=Date.parse(r.created_at);return <a className="and19-row-link" key={r.id} data-partner-refresh-row
      href={'#/insurance/request/'+encodeURIComponent(r.id)}
      onClick={event=>rememberInsuranceReturn(event,{scope:returnScope,route:'#/insurance/chats',caseId:r.id,filter:selected.view,search:selected.search,page:selected.page})}>
      <span className="insurance-chat-row-fields"><strong>{[r.brand,r.model].filter(Boolean).join(' ') || 'Страховое дело'}</strong>
        <small title={String(r.id)}>Дело №{partnerCaseDisplayNumber(r)}{Number.isFinite(created)&&<> · <time dateTime={r.created_at}>{insurerChatMoscowTime.format(created)} МСК</time></>}</small>
        <small>{insurancePresentation(r.insurance_stage,r.status,'partner').label}</small>
      </span>
      <span>{r.status==='rejected'||r.status==='cancelled'?'Переписка · только чтение':'Чат ›'}</span>
    </a>;})}
  </main>;
}

export function InsurerCabinet({inspectionOnly=false}:{inspectionOnly?:boolean}={}) {
  const { me,mode } = useMe();
  const dualPartnerRole = !!me?.roles.includes('insurer') && !!me?.roles.includes('inspection_operator');
  const [workspace,setWorkspace]=useState<'insurance'|'inspection'|'finance'|'common'>(inspectionOnly?'inspection':'insurance');
  const route = useRoute();
  // "processing" is the list view, never an inspection ID. Individual IDs
  // must open their own server-scoped case detail on desktop and mobile.
  const inspectionId = inspectionOnly && route[0]==='inspections' && route[1]!=='processing' ? route[1] : undefined;
  const [checkedSteps,setCheckedSteps] = useState<Record<string,boolean>>({});
  const canInsure=!!me?.roles.includes('insurer');
  const canInspect=!!me?.roles.some(role=>role==='insurer'||role==='inspection_operator');
  const identity=me?.id??'signed-out';
  const accessScope=identity+':'+mode+':'+(inspectionOnly?'inspection':'insurance');
  const returnScope=insuranceReturnScope(me?.id,mode);
  const listRoute:InsuranceListRoute=route[1]==='requests'?'#/insurance/requests':'#/insurance';
  const [draftScope,setDraftScope]=useState('');
  const currentDraft=draftScope===accessScope;
  const identityRef=useRef(accessScope);
  identityRef.current=accessScope;
  const finance=usePartnerResource<{entries:{id:string;kind:string;entry_type:string;amount_kopecks:string;note:string|null;created_at:string;request_id?:string|null}[];totals:{kind:string;accrued:string;paid:string;balance:string}[]}>(
    '/api/insurer/finance',accessScope+':finance',canInspect,true);
  // PostgreSQL monetary counters are text integers in kopecks. Avoid losing
  // precision or printing "NaN ₽" for missing/malformed backend totals.
  const money=(value:string|number|bigint|undefined|null)=>{
    const literal=String(value??'');
    if(!/^-?\d+$/.test(literal))return '—';
    const cents=BigInt(literal),negative=cents<0n,abs=negative?-cents:cents;
    const rubles=new Intl.NumberFormat('ru-RU').format(abs/100n);
    return (negative?'−':'')+rubles+','+String(abs%100n).padStart(2,'0')+' ₽';
  };
  const { busy, run } = useAction();
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [inspectionNotes,setInspectionNotes]=useState<Record<string,string>>({});
  const [inspectionView,setInspectionView]=useState<'active'|'history'>('active');
  const [inspectionPage,setInspectionPage]=useState(1);
  const [inspectionSearch,setInspectionSearch]=useState('');
  const [inspectionSearchReset,setInspectionSearchReset]=useState(0);
  const [inspectionReturnFocus,setInspectionReturnFocus]=useState<QueueReturnFocus|null>(null);
  const inspectionListRoute:InspectionListRoute=route[1]==='processing'?'#/inspections/processing':'#/inspections';
  const backToInspections=inspectionReturn.route(accessScope,inspectionId??'');
  const inspectionUrl=queuePath('/api/insurer/inspections',inspectionView,inspectionPage,inspectionSearch);
  const inspectionQueueHost=useRef<HTMLElement>(null);
  const inspections=usePartnerResource<ServiceQueuePage<any>>(inspectionUrl,accessScope+':inspections:'+inspectionUrl,canInspect&&currentDraft&&!inspectionId,true,inspectionQueueHost);
  const detailUrl='/api/insurer/inspections/'+encodeURIComponent(inspectionId??'');
  const detail=usePartnerResource<any>(detailUrl,accessScope+':detail:'+detailUrl,canInspect&&currentDraft&&!!inspectionId,true);
  const detailScope=accessScope+':'+(inspectionId??'');
  const caseRetry=useDetailRetryFocus(detailScope,detail.loading,!!detail.data,!!detail.error);
  const completedInspectionRef=useRef<HTMLElement>(null);
  const detailScopeRef=useRef(detailScope);
  detailScopeRef.current=detailScope;
  const [inspectionDraftScope,setInspectionDraftScope]=useState('');
  const [inspectionError,setInspectionError]=useState<{id:string;message:string}|null>(null);
  const [termsBlock,setTermsBlock]=useState<{scope:string;message:string}|null>(null);
  const blockedTerms=termsBlock?.scope===detailScope?termsBlock:null;
  const [pendingInspection,setPendingInspection]=useState<{scope:string;id:string;previous:unknown;status:string;acknowledged:boolean}|null>(null);
  const pendingHere=pendingInspection?.scope===detailScope?pendingInspection:null;
  const currentInspectionDraft=currentDraft&&inspectionDraftScope===detailScope;
  const hasInspectionDraft=!!inspectionId&&currentInspectionDraft&&
    (!!inspectionNotes[inspectionId]?.trim()||Object.entries(checkedSteps).some(([key,value])=>key.startsWith(inspectionId+':')&&value));
  useEffect(()=>{
    if(!hasInspectionDraft)return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[hasInspectionDraft]);
  useEffect(()=>{setInspectionDraftScope(detailScope);setCheckedSteps({});setInspectionNotes({});setPendingInspection(null);setInspectionError(null);setTermsBlock(null);},[detailScope]);
  useEffect(()=>{
    if(!pendingHere||!detail.data||detail.loading||detail.error||detail.data===pendingHere.previous)return;
    const id=pendingHere.id;
    if(detail.data.id!==id)return;
    if(detail.data.status==='sent_to_partner'&&pendingHere.acknowledged){
      // Acknowledged write with a lagging read: do not unlock another write.
      setInspectionError({id,message:'Ответ получен, но новое состояние пока не подтверждено. Повторите только чтение.'});
      return;
    }
    setPendingInspection(null);
    if(detail.data.status!=='sent_to_partner'){
      setCheckedSteps(old=>Object.fromEntries(Object.entries(old).filter(([key])=>!key.startsWith(id+':'))));
      setInspectionNotes(old=>{const values={...old};delete values[id];return values;});
      const confirmed=detail.data.status===pendingHere.status;
      setInspectionError(confirmed?null:{id,message:'Сервер подтвердил другое состояние заявки. Проверьте фактический статус.'});
      if(confirmed&&document.activeElement===document.body)completedInspectionRef.current?.focus();
    }else setInspectionError({id,message:'При повторном чтении заявка ещё в работе. Решение не подтверждено; проверьте состояние перед ручным повтором.'});
  },[pendingHere,detail.data,detail.loading,detail.error]);
  const [expires, setExpires] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<'action' | 'active' | 'all' | 'closed'>(
    route[1]==='requests' ? 'all' : 'action');
  const [search, setSearch] = useState('');
  const [searchReset,setSearchReset]=useState(0);
  const clearInsuranceSearch=()=>{setSearch('');setPage(1);setSearchReset(n=>n+1);};
  const [page,setPage]=useState(1);
  const insuranceListRef=useRef<HTMLHeadingElement>(null);
  const [insuranceReturnFocus,setInsuranceReturnFocus]=useState<{scope:string;caseId:string;filter:string;page:number;search:string}|null>(null);
  const goToInsuranceList=()=>{
    insuranceListRef.current?.focus({preventScroll:true});
    insuranceListRef.current?.scrollIntoView({block:'start'});
  };
  const queueUrl=queuePath('/api/insurer/requests',filter==='all'?'all':filter==='closed'?'history':'active',page,search,
    filter==='action'?{group:'action'}:filter==='active'?{group:'working'}:{});
  const requests=usePartnerResource<ServiceQueuePage<any>>(queueUrl,
    accessScope+':requests:'+queueUrl,!inspectionOnly&&canInsure&&currentDraft,true);
  const [actionError,setActionError]=useState('');
  useEffect(()=>{
    // This may be the same mounted component with a different login or a
    // switched insurer/inspection workspace. Reset all case-specific input.
    setDraftScope(accessScope);setCheckedSteps({});setNotes({});
    setInspectionNotes({});setExpires({});setActionError('');
    const saved=inspectionOnly?null:takeInsuranceReturn(returnScope,listRoute);
    setInsuranceReturnFocus(saved?{scope:accessScope,caseId:saved.caseId,filter:saved.filter,page:saved.page,search:saved.search}:null);
    setSearch(saved?.search??'');setPage(saved?.page??1);setInspectionView('active');setInspectionPage(1);setInspectionSearch('');
    setInspectionReturnFocus(null);
    setWorkspace(inspectionOnly?'inspection':'insurance');
    const restoredFilter=saved?.filter;
    setFilter(restoredFilter==='all'||restoredFilter==='active'||restoredFilter==='closed'||restoredFilter==='action'
      ?restoredFilter:route[1]==='requests'?'all':'action');
  },[accessScope]);
  // The account reset above runs first. Restoring before that effect lost
  // the consumed return context on a newly mounted inspection queue.
  useEffect(()=>{
    if(!inspectionOnly||inspectionId||!canInspect)return;
    const saved=inspectionReturn.take(accessScope,inspectionListRoute);
    if(!saved)return;
    setInspectionView(saved.view);setInspectionPage(saved.page);setInspectionSearch(saved.search);setInspectionSearchReset(n=>n+1);
    setInspectionReturnFocus({
      key:accessScope+':'+queuePath('/api/insurer/inspections',saved.view,saved.page,saved.search),
      href:'#/inspections/'+encodeURIComponent(saved.caseId),
    });
  },[inspectionOnly,inspectionId,canInspect,accessScope,inspectionListRoute]);
  async function update(id: string, status: 'completed' | 'rejected') {
    const startedAs=accessScope;
    const note = (currentDraft?(notes[id]??''):'').trim();
    const policyExpiresOn = currentDraft?expires[id]:undefined;
    if (status === 'rejected' && !note) {
      setActionError('Укажите причину отказа — клиент должен её видеть.');
      return;
    }
    if(status==='completed'&&!futureDate(policyExpiresOn??'')){
      setActionError('Укажите корректную будущую дату окончания полиса.');
      return;
    }
    if(inspectionOnly||!canInsure||!currentDraft)return;
    setActionError('');
    const result = await run(() => patch(`/api/insurer/requests/${id}`, {
      status, note: note || undefined,
      policyExpiresOn: status === 'completed' ? policyExpiresOn : undefined,
    }), 'Заявка обновлена');
    if(identityRef.current!==startedAs)return;
    if(result){
      setNotes(old=>{const value={...old};delete value[id];return value;});
      setExpires(old=>{const value={...old};delete value[id];return value;});
      requests.reload();
    }else setActionError('Изменение заявки не подтверждено. Обновите очередь перед повторной отправкой.');
  }
  async function checkInspectionTerms(){
    if(!blockedTerms||busy||!canInspect||!currentInspectionDraft)return;
    const startedAs=detailScope;
    const audience=me?.roles.includes('inspection_operator')?'inspection':'insurer';
    const accepted=await run(async()=>inspectionTermsAccepted(await get('/api/me/offers'),audience),null);
    if(detailScopeRef.current!==startedAs)return;
    if(accepted===true){setTermsBlock(null);setInspectionError(null);detail.reload();}
    else if(accepted===false){offerRequired.dispatchEvent(new Event('need'));}
  }
  async function decideInspection(id:string,status:'completed'|'rejected') {
    if(!canInspect||!currentInspectionDraft||busy||pendingHere||blockedTerms||(inspectionId===id&&detail.loading))return;
    const startedAs=detailScope;
    const note=(currentInspectionDraft?(inspectionNotes[id]??''):'').trim();
    if(!inspectionNoteValid(status,note)){
      setInspectionError({id,message:status==='rejected'?'Укажите причину отказа.':'Укажите фактический результат осмотра (не менее 5 символов).'});
      document.getElementById('inspection-note-'+id)?.focus();return;
    }
    setInspectionError(null);
    let refusedTerms:string|undefined;
    const result=await run(async()=>{
      try{return await patch('/api/insurer/inspections/'+id,{status,note:note||undefined});}
      catch(error){
        refusedTerms=inspectionConsentRefusal(error);
        throw error;
      }
    },status==='completed'?'Техосмотр отмечен выполненным':'Заявка отклонена');
    if(detailScopeRef.current!==startedAs)return;
    if(inspectionId===id&&refusedTerms!==undefined){
      // An explicit consent refusal is not an ambiguous write. Keep the draft and gate manual retry.
      setTermsBlock({scope:startedAs,message:refusedTerms||'Примите действующие условия.'});
      detail.reload();return;
    }
    if(inspectionId===id){
      // A lost response is ambiguous: fence writes until a new authorized detail read.
      setPendingInspection({scope:startedAs,id,previous:detail.data,status,acknowledged:result!==undefined});
      detail.reload();return;
    }
    if(result){
      setCheckedSteps(old=>Object.fromEntries(Object.entries(old).filter(([key])=>!key.startsWith(id+':'))));
      setInspectionNotes(old=>{const values={...old};delete values[id];return values;});
      inspections.reload();detail.reload();
    }else {setInspectionError({id,message:'Решение по техосмотру не подтверждено. Откройте карточку и проверьте фактическое состояние перед повторной отправкой.'});inspections.reload();}
  }
  const queue=readQueueForPath<any>(requests.data,queueUrl);
  const rows=queue?.items;
  const total=queue?(filter==='all'?queue.active+queue.history:filter==='closed'?queue.history:filter==='action'?queue.action:queue.working):0;
  const pages=queue?pageCount(total,queue.pageSize):1;
  const manualRequests=useExplicitQueueRetry(accessScope+':'+queueUrl,requests.loading,!!queue,!!requests.error,requests.reload,()=>insuranceListRef.current);
  const insurancePageFocus=useQueuePageFocus(accessScope+':'+filter+':'+search,page,!!queue&&!requests.loading);
  const insuranceOutOfRange=!!queue&&page>pages;
  const inspectionQueue=readQueueForPath<any>(inspections.data,inspectionUrl);
  const inspectionRows=inspectionQueue?.items??null;
  const inspectionPageFocus=useQueuePageFocus(accessScope+':'+inspectionView+':'+inspectionSearch,inspectionPage,!!inspectionQueue&&!inspections.loading);
  const inspectionCount=inspectionQueue?(inspectionView==='active'?inspectionQueue.active:inspectionQueue.history):0;
  const inspectionPages=inspectionQueue?pageCount(inspectionCount,inspectionQueue.pageSize):1;
  const inspectionOutOfRange=!!inspectionQueue&&inspectionPage>inspectionPages;
  useReturnedQueueFocus(inspectionQueueHost,inspectionReturnFocus,accessScope+':'+inspectionUrl,
    !inspectionId&&canInspect&&!!inspectionQueue&&!inspections.loading,()=>setInspectionReturnFocus(null));
  const financeData=finance.data;
  const visible=rows??[];
  useEffect(()=>{
    if(!insuranceReturnFocus||insuranceReturnFocus.scope!==accessScope||
      insuranceReturnFocus.filter!==filter||insuranceReturnFocus.page!==page||insuranceReturnFocus.search!==search||
      requests.loading||(!queue&&!requests.error))return;
    if(document.activeElement===document.body){
      const target=[...document.querySelectorAll<HTMLAnchorElement>('main a[href^="#/insurance/request/"]')]
        .find(link=>link.hash==='#/insurance/request/'+encodeURIComponent(insuranceReturnFocus.caseId)&&link.getClientRects().length>0)
        ??insuranceListRef.current;
      target?.focus();
    }
    setInsuranceReturnFocus(null);
  },[insuranceReturnFocus,accessScope,filter,page,search,queue,requests.loading,requests.error]);
  // A direct case read is independent of the current list window.
  if(inspectionId) {
    const item=detail.data;
    if(!item) return <main className="cabinet-page and20-inspection-detail">
      <a href={backToInspections} className="and20-return">← К техосмотрам</a>
      <div className="card" role={detail.error?'alert':'status'}>{!canInspect?'Техосмотр доступен только назначенному партнёру.':detail.error
        ? <>Не удалось загрузить техосмотр: {detail.error}
          <button type="button" className="btn ghost small" aria-disabled={detail.loading} onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={e=>{
            if(detail.loading)return;
            caseRetry.remember(e.currentTarget);detail.reload();
          }}>Повторить загрузку</button>
          {detail.loading&&<span role="status"> Повторно загружаем техосмотр…</span>}</>
        : 'Загрузка назначенного техосмотра…'}</div>
    </main>;
    const canRecord = item.status==='sent_to_partner';
    const decisionLocked=busy||!!pendingHere||detail.loading;
    const verified = currentInspectionDraft&&['documents','vehicle','result'].every(k=>checkedSteps[inspectionId+':'+k]===true);
    const note=(currentInspectionDraft?(inspectionNotes[inspectionId]??''):'').trim();
    return <main className="cabinet-page and20-inspection-detail">
      <a href={backToInspections} className="and20-return">← К техосмотрам</a>
      <section className="and20-role-header">
        <span className="and20-kicker">TRAKSOS · ТЕХОСМОТР</span>
        <h1 ref={caseRetry.title} tabIndex={-1} title={String(item.id)}>Техосмотр №{partnerCaseDisplayNumber(item)}</h1>
        <span className="and20-state">{inspectionStatusLabel(item.status)}</span>
      </section>
      <section className="card and20-inspection-vehicle">
        <strong>{[item.brand,item.model,item.year].filter(Boolean).join(' ') || 'Транспортное средство'}</strong>
        <span>{item.plate||'Госномер не указан'}</span>
        {item.vin&&<span>VIN: {item.vin}</span>}
        {item.customer_name&&<span>Клиент: {item.customer_name}</span>}
        {item.comment&&<p style={{overflowWrap:'anywhere'}}><b>Комментарий клиента:</b> {item.comment}</p>}
      </section>
      <div className="and20-inspection-stages" aria-label="Ход техосмотра">
        {inspectionStageLabels(item.status).map(step=>
          <span key={step.label} className={step.state} aria-current={step.state==='current'?'step':undefined}>{step.label}</span>)}
      </div>
      {blockedTerms&&canRecord&&<div className="banner warn" role="alert">{blockedTerms.message} Примите действующие условия в окне согласия, затем проверьте их принятие. Черновик сохранён на этой странице. <button type="button" className="btn ghost small" disabled={busy||detail.loading} onClick={checkInspectionTerms}>Проверить принятие условий</button></div>}
      {pendingHere&&<div className="banner warn" role="status">Решение ещё сверяется с сервером. Не отправляйте его повторно. <button type="button" className="btn ghost small" disabled={detail.loading} onClick={detail.reload}>Перечитать заявку</button></div>}
      {!canRecord&&inspectionError?.id===inspectionId&&<p className="banner warn" role="status">{inspectionError.message}</p>}
      {canRecord ? <section className="card and20-inspection-checks">
        <h2>Этапы работы</h2>
        {hasInspectionDraft&&<p className="note" role="status">Черновик ещё не сохранён. При уходе со страницы введённые данные могут быть потеряны.</p>}
        <p className="note">Отметьте только реально выполненные действия. TrakSOS не выдаёт диагностическую карту.</p>
        {([
          ['documents','Проверка документов'],
          ['vehicle','Осмотр транспортного средства'],
          ['result','Результат проверки'],
        ] as const).map(([key,label])=><label key={key} className="and20-inspection-check">
          <input type="checkbox" disabled={decisionLocked} checked={currentInspectionDraft&&checkedSteps[inspectionId+':'+key]===true}
            onChange={e=>setCheckedSteps(old=>({...old,[inspectionId+':'+key]:e.target.checked}))}/>
          <span>{label}</span>
        </label>)}
        <label className="and20-inspection-note">Комментарий / результат осмотра
          <textarea id={'inspection-note-'+inspectionId} className="field" maxLength={2000} disabled={decisionLocked} aria-invalid={inspectionError?.id===inspectionId&&!note} aria-describedby={inspectionError?.id===inspectionId?'inspection-error-'+inspectionId:undefined} value={currentInspectionDraft?(inspectionNotes[inspectionId]||''):''}
            placeholder="Фактические результаты проверки"
            onChange={e=>setInspectionNotes(old=>({...old,[inspectionId]:e.target.value}))}/>
        </label>
        {inspectionError?.id===inspectionId&&<div id={'inspection-error-'+inspectionId} className="banner warn" role="alert">{inspectionError.message}</div>}
        <button type="button" className="btn" disabled={decisionLocked||!!blockedTerms||!verified||!inspectionNoteValid('completed',note)}
          onClick={()=>decideInspection(inspectionId,'completed')}>Внести результат техосмотра</button>
        <button type="button" className="btn ghost" disabled={decisionLocked||!!blockedTerms||!currentInspectionDraft}
          onClick={()=>decideInspection(inspectionId,'rejected')}>Отказать с указанием причины</button>
        <p className="note">Завершение заявки в TrakSOS не означает выдачу диагностической карты. Её оформляют отдельно в уполномоченной системе.</p>
      </section> : <section className="card">
        <strong ref={completedInspectionRef} tabIndex={-1}>{item.status==='completed'?'Заявка завершена в TrakSOS':'Осмотр не активен'}</strong>
        {item.status==='completed'&&<p className="note">Официальная диагностическая карта оформляется отдельно уполномоченным оператором. Этот результат не является картой.</p>}
        {inspectionRecordedTime(item,fmtTime)&&<p className="note">{inspectionRecordedTime(item,fmtTime)}</p>}
        {['completed','rejected'].includes(item.status)&&!(typeof item.result_at==='string'&&Number.isFinite(Date.parse(item.result_at)))&&<p className="note">Дата фиксации результата не подтверждена отдельным событием.</p>}
        {item.staff_note&&<p style={{overflowWrap:'anywhere'}}><b>Результат / причина оператора:</b> {item.staff_note}</p>}
      </section>}
    </main>;
  }
  const insurerPriority = (rows??[]).find(r=>insuranceQueueGroup(r.insurance_stage,r.status)==='action')
    ??(rows??[]).find(r=>insuranceQueueGroup(r.insurance_stage,r.status)==='active');
  return (
    <main className="cabinet-page">
      <header className="cabinet-heading">
        <span className="label">TRAKSOS · Партнёрский кабинет</span>
        <h1>{workspace==='insurance'?'Страхование':workspace==='inspection'?'Техосмотры':workspace==='finance'?'Финансы':'Общие настройки'}</h1>
      </header>
      <nav className="partner-workspaces" aria-label="Разделы кабинета партнёра">
        {([['insurance','Страховки'],['inspection','Техосмотры'],['finance','Финансы'],['common','Общее']] as const)
          .filter(([key])=>(!inspectionOnly||key!=='insurance') && !(dualPartnerRole && (key==='insurance'||key==='inspection')))
          .map(([key,label])=><button type="button" key={key} className={'btn ghost'+(workspace===key?' active':'')}
            aria-pressed={workspace===key} onClick={()=>setWorkspace(key)}>{label}</button>)}
      </nav>
      {workspace==='insurance'&&!inspectionOnly&&canInsure&&<div className="row">
        <button type="button" className="btn small" onClick={goToInsuranceList}>К заявкам</button>
        <button type="button" className="btn ghost small" onClick={()=>{setFilter('action');clearInsuranceSearch();goToInsuranceList();}}>К заявкам, требующим действий</button>
      </div>}
      {workspace==='insurance'&&!inspectionOnly&&<section className="and20-insurer-overview"
        aria-label="Оперативный страховой кабинет">
        <div className="and20-role-header">
          <span className="and20-kicker">TRAKSOS · СТРАХОВОЙ ПАРТНЁР</span>
          <h2>Рабочий стол</h2>
          {search.trim()&&<p className="note">Сводка по текущему поиску</p>}
        </div>
        <div className="and20-partner-stats">
          {([
            ['Новые',queue?((queue.stages.received??0)+(queue.stages.unclassified??0)):undefined],
            ['В расчёте',queue?(queue.stages.preparing??0):undefined],
            ['Отправлены',queue?(queue.stages.offers_sent??0):undefined],
             ['Выбор клиента',queue?(queue.stages.selected??0):undefined],
            ['Оформлены',queue?.completed],
          ] as [string,number|undefined][]).map(([label,value])=><div key={label} className="and20-partner-stat">
            <small>{label}</small><strong>{value??'—'}</strong>
          </div>)}
        </div>
        {insurerPriority&&<a className="and20-insurer-focus" href={'#/insurance/request/'+encodeURIComponent(insurerPriority.id)}
          onClick={event=>rememberInsuranceReturn(event,{scope:returnScope,route:listRoute,caseId:insurerPriority.id,filter,search,page})}>
          <span className="and20-card-heading">Дело №{partnerCaseDisplayNumber(insurerPriority)} · {insurerPriority.brand||'Грузовой автомобиль'} {insurerPriority.model||''}</span>
          <span className="and20-state">{insurancePresentation(insurerPriority.insurance_stage,insurerPriority.status,'partner').label}</span>
          <span className="and20-small-text">{insurancePresentation(insurerPriority.insurance_stage,insurerPriority.status,'partner').next}</span>
          <b>Открыть страховое дело ›</b>
        </a>}
      </section>}
      {workspace==='inspection'&&<section className="stack" ref={inspectionQueueHost} onFocusCapture={onPartnerRowFocus}>
        <p className="sub" tabIndex={-1} data-partner-refresh-summary data-queue-return-heading>Здесь отображаются исключительно назначенные вам заявки на техосмотр. Страховые полисы и предложения в этом разделе не показываются.</p>
        <div className="cabinet-metrics">
          <div className="card tile"><span className="label">Заявок на техосмотр</span><b className="tile-value">{inspectionQueue?inspectionQueue.active+inspectionQueue.history:'—'}</b></div>
          <div className="card tile"><span className="label">В работе</span><b className="tile-value">{inspectionQueue?.active??'—'}</b></div>
          <div className="card tile"><span className="label">История</span><b className="tile-value">{inspectionQueue?.history??'—'}</b></div>
        </div>
        <div className="row partner-queue-filters" role="group" aria-label="Показ техосмотров">
          <button type="button" className="chip" aria-pressed={inspectionView==='active'} onClick={()=>{setInspectionView('active');setInspectionPage(1);}}>В работе</button>
          <button type="button" className="chip" aria-pressed={inspectionView==='history'} onClick={()=>{setInspectionView('history');setInspectionPage(1);}}>История техосмотров</button>
          <button type="button" className="btn ghost small" onClick={inspections.reload}>Обновить</button>
        </div>
        {actionError&&<div className="banner warn" role="alert">{actionError}</div>}
        <ServiceQueueSearch key={accessScope+':inspection-search:'+inspectionSearchReset} partnerFocus label="Найти техосмотр" value={currentDraft?inspectionSearch:''}
          onSearch={value=>{setInspectionSearch(value);setInspectionPage(1);}}/>
        <PartnerQueueNavigation label="Страницы техосмотров" page={inspectionPage} pages={inspectionQueue?inspectionPages:null}
          total={inspectionQueue?inspectionCount:null} status={inspectionPageFocus.status}
          move={(page,origin)=>{inspectionPageFocus.remember(page,origin);setInspectionPage(page);}}/>
        {inspectionRows&&inspections.loading&&<p className="note" role="status">Обновляем список техосмотров… Показаны последние проверенные сведения.</p>}
        {inspectionOutOfRange?null:!inspectionRows?<div className="empty" role={inspections.error?'alert':'status'}>{inspections.error?
            <>Не удалось загрузить техосмотры: {inspections.error}
              <button type="button" className="btn ghost small" data-partner-refresh-retry onClick={e=>{inspectionPageFocus.remember(inspectionPage,e.currentTarget);inspections.reload();}}>Повторить загрузку техосмотров</button></>
            :'Загружаем техосмотры…'}</div>:
          inspectionRows.length===0&&inspectionQueue!.active+inspectionQueue!.history===0&&!inspectionSearch.trim()?<div className="card stack"><h2>Техосмотров пока нет</h2><p>Здесь появятся назначенные заявки и история. Оформление диагностической карты будет добавлено отдельно.</p><button type="button" className="btn ghost" onClick={inspections.reload}>Обновить</button></div>:
          inspectionRows.length===0 ?
          <div className="empty">{inspectionSearch.trim()?'По выбранным условиям техосмотров нет':inspectionView==='history'?'История техосмотров пока пуста':'Активных техосмотров сейчас нет'}</div> :
          inspectionRows.map(r=><article className="card stack" key={r.id} data-partner-refresh-row>
            <b>{r.brand} {r.model}</b><span>{r.plate||'Номер не указан'} · {fmtTime(r.created_at)}</span>
            {inspectionOnly&&<a className="btn inspection-queue-open" href={'#/inspections/'+encodeURIComponent(r.id)} onClick={event=>inspectionReturn.remember(event,{scope:accessScope,route:inspectionListRoute,caseId:r.id,view:inspectionView,search:inspectionSearch,page:inspectionPage})}>
              <span>Открыть техосмотр и этапы</span><span aria-hidden="true">→</span>
            </a>}
            <span className="pill">{inspectionStatusLabel(r.status)}</span>
            {r.comment&&<p style={{minWidth:0,overflowWrap:'break-word'}}>{r.comment}</p>}
            {r.staff_note&&<p className="note" style={{minWidth:0,overflowWrap:'break-word'}}>{r.staff_note}</p>}
            {r.status==='sent_to_partner'&&<>
              <label className="stack"><span className="label">Комментарий или причина отказа</span>
                <textarea id={'inspection-note-'+r.id} className="field" maxLength={2000} disabled={busy} aria-describedby={inspectionError?.id===r.id?'inspection-error-'+r.id:undefined} value={currentInspectionDraft?(inspectionNotes[r.id]??''):''}
                  onChange={e=>setInspectionNotes(v=>({...v,[r.id]:e.target.value}))}/></label>
              {inspectionError?.id===r.id&&<div id={'inspection-error-'+r.id} className="banner warn" role="alert">{inspectionError.message}</div>}
              <div className="row">
                {!inspectionOnly&&<a className="btn small" href={'#/inspections/'+encodeURIComponent(r.id)}>Открыть этапы осмотра</a>}
                <button type="button" className="btn ghost small" disabled={busy||!currentInspectionDraft} aria-disabled={inspections.loading||undefined}
                  onClick={()=>{if(!inspections.loading)void decideInspection(r.id,'rejected');}}>Отказать</button>
              </div>
              <p className="note">Отметка выполнения не является выдачей диагностической карты.</p>
            </>}
          </article>)}
        <p className="note">Назначение выполняет администратор. Выполнение заявки фиксируется отдельно от выдачи диагностической карты.</p>
      </section>}
      {workspace==='finance'&&<section className="stack">
        <p className="sub">Подтверждённые финансовые проводки по двум направлениям. Заявки без начислений не считаются доходом.</p>
        {!financeData?<div className="empty" role={finance.error?'alert':'status'}>{finance.error
          ? <>Не удалось загрузить финансы: {finance.error}
            <button type="button" className="btn ghost small" onClick={finance.reload}>Повторить загрузку финансов</button></>
          : 'Загружаем финансовый реестр…'}</div>:<>
          <div className="cabinet-metrics">
            {(['insurance','inspection'] as const).map(kind=>{
              const total=financeData.totals.find(t=>t.kind===kind);
              return <div className="card tile" key={kind}>
                <span className="label">{kind==='insurance'?'Страхование':'Техосмотры'}</span>
                <b className="tile-value">{money(total?.balance??(financeData.entries.length===0&&financeData.totals.length===0?'0':undefined))}</b>
                <small>{financeData.entries.length===0&&financeData.totals.length===0?'Операций пока нет':`Начислено: ${money(total?.accrued)} · Выплачено: ${money(total?.paid)}`}</small>
              </div>;
            })}
            <div className="card tile"><span className="label">Общий остаток</span>
              <b className="tile-value">{financeData.totals.every(t=>/^-?\d+$/.test(String(t.balance)))?
                  money(financeData.totals.reduce((sum,t)=>sum+BigInt(t.balance),0n)):'—'}</b>
              <small>По всем подтверждённым проводкам</small>
            </div>
          </div>
          <h2>История операций</h2>
          {financeData.entries.length===0?<div className="empty">Подтверждённых операций пока нет.</div>:
            financeData.entries.map(entry=><article className="card between" key={entry.id}>
              <div className="stack"><b>{entry.kind==='insurance'?'Страхование':'Техосмотр'} · {entry.entry_type==='accrual'?'Начисление':entry.entry_type==='payout'?'Выплата':'Корректировка'}</b>
                <small>{fmtTime(entry.created_at)}</small>
                 {entry.request_id&&<small>Дело №{partnerCaseDisplayNumber({id:entry.request_id})}</small>}
                 {entry.note&&<small>{entry.note}</small>}</div>
              <b>{entry.entry_type==='accrual'?'+':'−'}{money(entry.amount_kopecks)}</b>
            </article>)}
        </>}
      </section>}
      {workspace==='common'&&<section className="card stack">
        <h2>Общие разделы партнёра</h2>
        <a className="linkrow" href="#/profile">Профиль и настройки</a>
        <a className="linkrow" href="#/help">Помощь и инструкции</a>
        <a className="linkrow" href="#/offer/privacy">Обработка персональных данных</a>
      </section>}
      {workspace==='insurance'&&!inspectionOnly&&<>
      <h2 ref={insuranceListRef} tabIndex={-1}>Рабочая очередь</h2>
      <div className="sub">Только страховые заявки, переданные вам TrakSOS. Остальные автомобили и сведения о клиентах недоступны.</div>
      {canInsure&&<div className="web-case-toolbar">
        <div className="row" role="group" aria-label="Фильтр страховых заявок">
          {([['action','Требуют действий'],['active','В работе'],['all','Все'],['closed','Закрытые']] as const).map(([key,title])=>
            <button key={key} type="button" className="chip" aria-pressed={filter===key} onClick={()=>{setFilter(key);setPage(1);}}>{title}</button>)}
        </div>
        {currentDraft&&<ServiceQueueSearch key={accessScope+':insurance-search:'+searchReset} label="Найти автомобиль" placeholder="Марка, модель или госномер"
          value={search} onSearch={value=>{setSearch(value);setPage(1);}}/>}
      </div>}
      <PartnerQueueNavigation label="Страницы страховых заявок" page={page} pages={queue?pages:null}
        total={queue?total:null} status={insurancePageFocus.status}
        move={(next,origin)=>{insurancePageFocus.remember(next,origin);setPage(next);}}/>
      {!rows ? <div className="empty" role={requests.error&&!manualRequests.retrying?'alert':'status'}>
        {manualRequests.retrying?'Повторно загружаем заявки…':requests.error?'Не удалось загрузить страховые дела: '+requests.error:'Загружаем заявки…'}
        {(requests.error||manualRequests.retrying)&&<button type="button" className="btn ghost small" onClick={manualRequests.retry}
          aria-disabled={manualRequests.retrying||undefined} onFocus={e=>keepQueueControlVisible(e.currentTarget)}>
          Повторить загрузку заявок
        </button>}
      </div>
        : <div className="stack">
          {requests.loading&&<p className="note" role="status">Обновляем очередь…</p>}
          {search.trim()&&<p className="note">Показатели по текущему поиску, не по всем назначенным делам.</p>}
          <div className="cabinet-metrics insurer-insurance-metrics">
            <div className="card tile"><span className="label">{search.trim()?'Найдено':'Всего назначено'}</span><b className="tile-value">{queue!.active+queue!.history}</b></div>
            <div className="card tile"><span className="label">Требуют действий</span><b className="tile-value">{queue!.action}</b></div>
            <div className="card tile"><span className="label">В работе</span><b className="tile-value">{queue!.working}</b></div>
            <div className="card tile"><span className="label">Закрыто</span><b className="tile-value">{queue!.history}</b></div>
          </div>

          {actionError&&<div className="banner warn" role="alert">{actionError}</div>}
          {!insuranceOutOfRange&&<span className="label">Показано заявок: {visible.length} из {total}{search.trim()?' по поиску':''}</span>}
          {!insuranceOutOfRange&&queue!.active+queue!.history===0&&!search.trim()&&<InsurerEmptyState onRefresh={requests.reload}/>}
           {!insuranceOutOfRange&&!visible.length && (queue!.active+queue!.history>0||!!search.trim()) && <div className="empty">{search.trim()?<>По запросу в выбранной очереди ничего не найдено. <button type="button" className="btn ghost small" onClick={clearInsuranceSearch}>Очистить запрос</button></>:filter==='action'?'Нет заявок, требующих действий. Новые обращения появятся здесь.':filter==='active'?'Нет заявок в работе.':'По выбранным фильтрам заявок нет.'}</div>}
          <div className="web-insurance-grid">
          {!insuranceOutOfRange&&visible.map((r) => {
            const state=insurancePresentation(r.insurance_stage,r.status,'partner');
            return <details key={r.id} data-partner-refresh-row onFocusCapture={onPartnerRowFocus} className={'card insurer-case-card tone-'+state.tone}>
              <summary className="insurer-case-summary">
                <span className="insurer-case-summary-main">
                  <span className="insurance-step-title">СТРАХОВОЕ ДЕЛО · {r.plate || 'БЕЗ НОМЕРА'}</span>
                  <strong>{r.brand} {r.model ?? ''}</strong>
                  <span className="insurer-case-next">{state.next}</span>
                  <small>Поступила {fmtTime(r.created_at)} · нажмите для подробностей</small>
                </span>
                <span className={'insurer-case-state tone-'+state.tone}>
                  <span className="insurer-case-state-dot" aria-hidden="true">●</span><span>{state.label}</span>
                </span>
              </summary>
              <div className="stack">
                <span className="note">{r.plate || 'Без номера'} · Подана {fmtTime(r.created_at)}</span>
                {r.comment && <span className="note">Комментарий клиента: {r.comment}</span>}
                {r.insurance_stage && <div className="insurance-agent-preview">
                  <b>Следующий шаг: {state.next}</b>
                  <p className="note">{state.detail} ФИО, сведения о грузовике, предложения и переписка открываются в рабочем деле.</p>
                  <a className="btn" href={'#/insurance/request/'+encodeURIComponent(r.id)}
                    onClick={event=>rememberInsuranceReturn(event,{scope:returnScope,route:listRoute,caseId:r.id,filter,search,page})}>Открыть страховую заявку и чат →</a>
                </div>}
                {!r.insurance_stage&&<a className="btn ghost small" href={'#/insurance/request/'+encodeURIComponent(r.id)}
                  onClick={event=>rememberInsuranceReturn(event,{scope:returnScope,route:listRoute,caseId:r.id,filter,search,page})}>Открыть дело №{partnerCaseDisplayNumber(r)} →</a>}
                {r.staff_note && <span className="note">Последний ответ: {r.staff_note}</span>}
                {r.policy_expires_on && <span className="note">Срок полиса: {String(r.policy_expires_on).slice(0, 10)}</span>}
                {r.status === 'sent_to_partner' && !r.insurance_stage && <>
                  <label className="stack">
                    <span className="label">Действует до</span>
                    <input className="field" type="date" value={currentDraft?(expires[r.id]??''):''}
                       min={new Date(Date.now()+86400000).toISOString().slice(0,10)}
                      onChange={(e) => setExpires((old) => ({ ...old, [r.id]: e.target.value }))} />
                  </label>
                  <textarea className="field" aria-label="Комментарий страховщика" maxLength={2000}
                    placeholder="Комментарий или причина отказа"
                    value={currentDraft?(notes[r.id]??''):''} onChange={(e) => setNotes((old) => ({ ...old, [r.id]: e.target.value }))} />
                  <div className="grid2">
                    <button type="button" className="btn small" disabled={busy||!currentDraft||!futureDate(expires[r.id]??'')} onClick={() => update(r.id, 'completed')}>Полис оформлен</button>
                    <button type="button" className="btn ghost small" disabled={busy} onClick={() => update(r.id, 'rejected')}>Отказать</button>
                  </div>
                </>}
              </div>
            </details>;
          })}
          </div>
        </div>}
      </>}

    </main>
  );
}


function InsurerEmptyState({onRefresh}:{onRefresh:()=>void}){
  const stages=[
    ['◇','Получение обращения','Клиент выбирает страхового агента и передаёт сведения о грузовике.'],
    ['▤','Подготовка расчётов','Вы проверяете документы и вручную готовите до 20 предложений.'],
    ['◈','Выбор клиентом','Клиент сравнивает стоимость и подтверждает нужный вариант.'],
    ['✓','Выдача полиса','Вы оформляете документ у страховщика и прикрепляете PDF в переписке.'],
  ];
  return <div className="insurer-empty-workspace stack">
    <div className="insurer-overview">
      <div className="insurer-stat"><span>Назначено</span><strong>0</strong><small>Пока нет заявок</small></div>
      <div className="insurer-stat"><span>Входящие</span><strong>0</strong><small>Ожидают приёма</small></div>
      <div className="insurer-stat"><span>На оформлении</span><strong>0</strong><small>Дела в работе</small></div>
      <div className="insurer-stat"><span>Завершены</span><strong>0</strong><small>Переданные полисы</small></div>
    </div>
    <section className="card insurer-empty-intro">
      <div className="insurer-empty-symbol" aria-hidden="true">◇</div>
      <div className="stack"><span className="insurance-step-title">РАБОЧАЯ ОЧЕРЕДЬ</span>
        <h2>Назначенных заявок пока нет</h2>
        <p>Когда клиент выберет вас страховым партнёром, здесь появится его обращение, анкета автомобиля и переписка.
        Заявки от других агентств недоступны.</p>
        <div className="row"><button className="btn small" type="button" onClick={onRefresh}>↻ Проверить новые заявки</button>
          <a className="btn ghost small" href="#/profile">Профиль партнёра</a></div>
      </div>
    </section>
    <section className="card insurer-workflow-guide">
      <div><span className="insurance-step-title">РАБОЧИЙ ПРОЦЕСС</span><h2>Как обрабатывается страхование</h2>
        <p className="note">Оформление у страховой компании проходит вручную, без API-интеграции.</p></div>
      <div className="insurer-workflow-steps">{stages.map(([symbol,title,description],i)=>
        <div className="insurer-workflow-step" key={title}>
          <span className="insurer-workflow-icon" aria-hidden="true">{symbol}</span>
          <small>Этап {i+1}</small><b>{title}</b><p>{description}</p>
        </div>)}
      </div>
    </section>
  </div>;
}
