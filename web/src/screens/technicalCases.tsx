import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, get, post } from '../api.ts';
import {caseSearchTerm,caseMoscowTime,caseIdentityLabel,caseFormErrors,caseSubmissionReceipt,caseReviewReceipt} from './technicalCasePresentation20261209.ts';
import { Back, useMe } from '../ui.tsx';

interface RepairCase {
  id: string; make: string; model: string; production_year: number|null;
  ecu: string; code: string; symptoms: string; checks_performed: string;
  verified_fix: string; provenance_note: string; created_at?: string; reviewed_at?: string; author_id?: string;
}
const empty = {
  make: '', model: '', productionYear: '', ecu: '', code: '',
  symptoms: '', checksPerformed: '', verifiedFix: '', provenanceNote: '',
};
// A transient read removes its retry button. Restore focus to the result
// before the next action, unless the user has already moved elsewhere.
function useCaseRetryFocus(loading:boolean,error:string){
  const button=useRef<HTMLButtonElement>(null), target=useRef<HTMLElement>(null);
  const pending=useRef<HTMLButtonElement|null>(null);
  useLayoutEffect(()=>{
    if(loading||!pending.current)return;
    const origin=pending.current;pending.current=null;
    const active=document.activeElement;
    if(active!==document.body&&active!==origin)return;
    (error?button.current:target.current)?.focus();
  },[loading,error]);
  return {button,target:(node:HTMLElement|null)=>{target.current=node;},begin:()=>{if(document.activeElement===button.current)pending.current=button.current;},
    reset:()=>{pending.current=null;}};
}

function CaseTime({label,value}:{label:string;value:string}){
  const formatted=caseMoscowTime(value);
  return formatted?<>{label} <time dateTime={value}>{formatted}</time></>:<>{label} время не подтверждено</>;
}
export function RepairCases() {
  const { me } = useMe();
  const [term, setTerm] = useState('');
  const [appliedTerm,setAppliedTerm]=useState('');
  const [items, setItems] = useState<RepairCase[]>([]);
  const [hasMore,setHasMore]=useState<boolean|null>(null);
  const [value, setValue] = useState(empty);
  const [editor, setEditor] = useState(false);
  const [loading, setLoading] = useState(false);
  const [submitting,setSubmitting] = useState(false);
  const [submitError,setSubmitError]=useState('');
  const [uncertainSubmit,setUncertainSubmit]=useState(false);
  const submitLock=useRef(false);
  const requestId=useRef<string|null>(null);
  const supportsRetry=useRef(false);
  const editorTrigger=useRef<HTMLButtonElement>(null);
  const editorHeading=useRef<HTMLElement>(null);
  const editorFocus=useRef(false);
  const makeField=useRef<HTMLInputElement>(null);
  const yearField=useRef<HTMLInputElement>(null);
  const [validation,setValidation]=useState(false);
  const fields=caseFormErrors(value.make,value.productionYear);
  useEffect(()=>{if(editorFocus.current){editorFocus.current=false;if(editor)editorHeading.current?.focus();else editorTrigger.current?.focus();}},[editor]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const retryFocus=useCaseRetryFocus(loading,error);
  const permitted = !!me?.roles.some((r)=>['admin','moderator'].includes(r)) ||
    (!!me?.roles.some((r)=>['master','service'].includes(r)) && me?.performer?.verification === 'approved');
  const identity=(me?.id??'')+':'+String(permitted);
  const [visibleIdentity,setVisibleIdentity]=useState('');
  const identityRef=useRef(identity);
  identityRef.current=identity;
  const requestSerial=useRef(0);
  const successfulQuery=useRef<{identity:string;term:string}|null>(null);
  // Never render another account's approved technical cases while the new
  // bearer or verification status is still loading.
  const currentItems=permitted&&visibleIdentity===identity?items:[];
  const change = (field: keyof typeof empty, v: string) => setValue((prev)=>({...prev, [field]:v}));

  const load = async (searchTerm:string) => {
    const requestId=++requestSerial.current;
    const requestedBy=identity;
    const query=caseSearchTerm(searchTerm);
    if(successfulQuery.current?.identity!==requestedBy||successfulQuery.current?.term!==query){successfulQuery.current=null;setItems([]);setHasMore(null);}
    setLoading(true);setError('');
    try {
      const result=await get<{items:RepairCase[];requestIdentity?:boolean;hasMore?:boolean}>('/api/tech/repair-cases?q='+encodeURIComponent(query));
      if(requestId!==requestSerial.current||identityRef.current!==requestedBy)return;
      if(!Array.isArray(result?.items))throw new Error('Некорректный ответ каталога ремонтов');
      supportsRetry.current=result.requestIdentity===true;
      successfulQuery.current={identity:requestedBy,term:query};
      setItems(result.items);
      setHasMore(typeof result.hasMore==='boolean'?result.hasMore:null);
    } catch(e:any) {
      if(requestId!==requestSerial.current||identityRef.current!==requestedBy)return;
      const previous=successfulQuery.current;
      const transient=e instanceof ApiError&&e.status>=500&&e.status<600;
      if(!transient||previous?.identity!==requestedBy||previous?.term!==query){successfulQuery.current=null;setItems([]);setHasMore(null);}
      setError(e?.message||'Не удалось загрузить кейсы');
    } finally {
      if(requestId===requestSerial.current&&identityRef.current===requestedBy)setLoading(false);
    }
  };
  useEffect(()=>{
    // Invalidate a previous user's in-flight GET and any private editor data.
    requestSerial.current++;
    retryFocus.reset();
    successfulQuery.current=null;
    requestId.current=null;supportsRetry.current=false;
    setVisibleIdentity(identity);
    setItems([]);setHasMore(null);setTerm('');setAppliedTerm('');setValue(empty);setEditor(false);
    setError('');setNotice('');setSubmitting(false);setSubmitError('');setUncertainSubmit(false);submitLock.current=false;setValidation(false);
    if(permitted)void load('');
    else setLoading(false);
  },[identity]); // eslint-disable-line

  if(!permitted) return <main><Back to="trakbot"/><h1>Технические кейсы</h1><p className="note">Доступны только проверенным специалистам.</p></main>;
  return <main>
    <Back to="tech/codes" />
    <h1>Реальная практика ремонтов</h1>
    <p className="sub">Проверенные кейсы специалистов TrakSOS. Это опыт ремонта конкретной машины, а не заводская инструкция для всех модификаций.</p>
    <form className="compose" onSubmit={(e)=>{e.preventDefault();const next=caseSearchTerm(term);setAppliedTerm(next);void load(next);}}>
      <input className="field" aria-label="Поиск кейса" placeholder="Марка, модель, блок или код" value={term} onChange={(e)=>setTerm(e.target.value)}/>
      <button className="btn small technical-case-primary technical-case-search" disabled={loading||submitting}>{loading?'Загрузка…':'Поиск'}</button>
    </form>
    {caseSearchTerm(term)!==appliedTerm&&<p className="note">Нажмите «Поиск», чтобы применить новый запрос.</p>}
    <p className="note" role="status" tabIndex={-1} ref={retryFocus.target}>{loading?'Загружаем случаи ремонта…':error?'Поиск не завершён.':`Найдено в текущей выборке: ${currentItems.length}.`} Запрос: {appliedTerm||'все случаи'}.</p>
    {!loading&&!error&&hasMore===true&&<p className="note">Показаны первые 30. Есть ещё случаи: уточните запрос.</p>}
    {!loading&&!error&&hasMore===null&&currentItems.length>=30&&<p className="note">Показано не более 30 первых результатов. Уточните запрос: другие случаи могут не отображаться.</p>}
    {error && <div className="banner warn" role="alert">{error}
      <button type="button" className="btn ghost small" ref={retryFocus.button} onClick={()=>{retryFocus.begin();void load(appliedTerm);}} disabled={loading}>
        Повторить загрузку кейсов
      </button>
    </div>}
    {error&&currentItems.length>0&&<p className="note" role="status">Последняя подтверждённая выборка по этому запросу. Не удалось обновить.</p>}
    {notice && <p className="note" role="status">{notice}</p>}
    {currentItems.map((item)=><details key={item.id} className="card">
      <summary style={{overflowWrap:'anywhere'}}><b>{item.make} {item.model}</b> · {caseIdentityLabel(item)}</summary>
      <div className="stack" style={{overflowWrap:'anywhere',minWidth:0}}>
        {item.reviewed_at&&<span className="note"><CaseTime label="Проверено:" value={item.reviewed_at}/></span>}
        <span className="label">Симптомы</span><p style={{whiteSpace:'pre-wrap'}}>{item.symptoms}</p>
        <span className="label">Что проверили</span><p style={{whiteSpace:'pre-wrap'}}>{item.checks_performed}</p>
        <span className="label">Что помогло в том случае</span><p style={{whiteSpace:'pre-wrap'}}>{item.verified_fix}</p>
        {item.provenance_note && <span className="note">Происхождение: {item.provenance_note}</span>}
      </div>
    </details>)}
    {!loading && !error && !currentItems.length && <p className="note">Проверенных случаев по запросу пока нет.</p>}
    <div className="card">
      <button ref={editorTrigger} type="button" className="btn ghost" aria-expanded={editor} aria-controls="repair-case-editor" disabled={submitting} onClick={()=>{editorFocus.current=true;setEditor(!editor);}}>
        {editor?'Скрыть форму':'Добавить случай ремонта'}
      </button>
      {editor && <form id="repair-case-editor" className="stack" onSubmit={async(e)=>{
        e.preventDefault();
        if(submitLock.current||submitting||(uncertainSubmit&&!requestId.current))return;
        setValidation(true);setSubmitError('');
        if(fields.make||fields.year){(fields.make?makeField:yearField).current?.focus();return;}
        const submittedBy=identity;
        const wasUncertain=uncertainSubmit;
        if(!requestId.current&&supportsRetry.current&&typeof globalThis.crypto?.randomUUID==='function')requestId.current=globalThis.crypto.randomUUID();
        const key=requestId.current;
        submitLock.current=true;setSubmitting(true);setNotice('');
        try{
          const receipt=await post(key?'/api/tech/repair-cases/retryable':'/api/tech/repair-cases',{
            ...value,
            productionYear:value.productionYear?Number(value.productionYear):undefined,
            ...(key?{requestId:key}:{}),
          });
          if(identityRef.current!==submittedBy)return;
          if(!caseSubmissionReceipt(receipt)||(key&&(receipt as {requestId?:string}).requestId!==key)){setUncertainSubmit(true);setSubmitError(key?'Квитанция не подтверждена. Можно повторить ту же отправку с прежним идентификатором.':'Квитанция не подтверждена. Возможно, кейс принят. Повторная отправка заблокирована; уточните результат в поддержке.');return;}
          requestId.current=null;setUncertainSubmit(false);
          setNotice('Получена квитанция отправки кейса №'+receipt.id+' на техническую проверку. Текущий статус публикации проверяется отдельно.');
          setValue(empty);setValidation(false);editorFocus.current=true;setEditor(false);
        }catch(e:any){
          if(identityRef.current===submittedBy){
            if(!wasUncertain&&e instanceof ApiError&&[400,401,403,422].includes(e.status)){requestId.current=null;setSubmitError(e.message);}
            else {if(e instanceof ApiError&&e.status===409&&e.code==='repair_case_request_conflict')requestId.current=null;setUncertainSubmit(true);setSubmitError(requestId.current?'Ответ об отправке не подтверждён. Повторите только эту же отправку с прежним идентификатором.':'Ответ об отправке не подтверждён. Не отправляйте этот кейс повторно. Уточните результат в поддержке.');}
          }
        }finally{
          if(identityRef.current===submittedBy){submitLock.current=false;setSubmitting(false);}
        }
      }}>
        <b ref={editorHeading} tabIndex={-1}>Какой ремонт действительно помог?</b>
        <span className="note">Не прикладывай VIN, номер машины, телефон клиента и текст из чужой платной документации. Публикация только после проверки.</span>
        {submitError&&<div role="alert" className="banner warn">{submitError}{uncertainSubmit&&<> <a href="#/support/new">Обратиться в поддержку</a>. Черновик останется до выхода из этого раздела.</>}</div>}
        <fieldset disabled={submitting||uncertainSubmit} style={{border:0,padding:0,margin:0,minWidth:0}} className="stack">
        <div className="grid2">
          <label className="technical-case-field"><span id="repair-make-label">Марка</span><input aria-labelledby="repair-make-label" ref={makeField} aria-invalid={validation&&!!fields.make} aria-describedby={validation&&fields.make?'repair-make-error':undefined} className="field" required maxLength={60} placeholder="Марка" value={value.make} onChange={e=>change('make',e.target.value)} />
          {validation&&fields.make&&<span id="repair-make-error" className="err">{fields.make}</span>}</label>
          <label className="technical-case-field">Модель<input className="field" maxLength={80} placeholder="Модель" value={value.model} onChange={e=>change('model',e.target.value)} /></label>
          <label className="technical-case-field"><span id="repair-year-label">Год</span><input aria-labelledby="repair-year-label" ref={yearField} aria-invalid={validation&&!!fields.year} aria-describedby={validation&&fields.year?'repair-year-error':undefined} className="field" inputMode="numeric" maxLength={4} placeholder="Год" value={value.productionYear} onChange={e=>change('productionYear',e.target.value.replace(/\D/g,'').slice(0,4))} />
          {validation&&fields.year&&<span id="repair-year-error" className="err">{fields.year}</span>}</label>
          <label className="technical-case-field">Блок управления<input className="field" maxLength={80} placeholder="Блок управления" value={value.ecu} onChange={e=>change('ecu',e.target.value)} /></label>
          <label className="technical-case-field">Код ошибки<input className="field" maxLength={35} placeholder="Код ошибки" value={value.code} onChange={e=>change('code',e.target.value)} /></label>
        </div>
        <label className="technical-case-field">Симптомы<textarea className="field" required minLength={15} maxLength={2000} rows={3} placeholder="Симптомы" value={value.symptoms} onChange={e=>change('symptoms',e.target.value)} /></label>
        <label className="technical-case-field">Проверки<textarea className="field" required minLength={15} maxLength={2000} rows={3} placeholder="Что проверяли?" value={value.checksPerformed} onChange={e=>change('checksPerformed',e.target.value)} /></label>
        <label className="technical-case-field">Результат ремонта<textarea className="field" required minLength={15} maxLength={2000} rows={3} placeholder="Подтверждённый результат ремонта" value={value.verifiedFix} onChange={e=>change('verifiedFix',e.target.value)} /></label>
        <label className="technical-case-field">Источник · необязательно<textarea className="field" maxLength={800} rows={2} placeholder="Источник: своя практика, дата, особенности (без личных данных)" value={value.provenanceNote} onChange={e=>change('provenanceNote',e.target.value)} /></label>
        <button className="btn technical-case-primary" disabled={submitting||uncertainSubmit}>{submitting?'Отправляем…':'Отправить на проверку'}</button>
        </fieldset>
        {uncertainSubmit&&requestId.current&&<button type="submit" className="btn ghost" disabled={submitting}>Повторить ту же отправку</button>}
      </form>}
    </div>
  </main>;
}

export function TechnicalCasesReview() {
  const {me}=useMe();
  const admin=!!me?.roles.includes('admin');
  const identity=(me?.id??'')+':'+String(admin);
  const identityRef=useRef(identity);
  identityRef.current=identity;
  const requestSerial=useRef(0);
  const [visibleIdentity,setVisibleIdentity]=useState('');
  const [items,setItems]=useState<RepairCase[]>([]);
  const [notes,setNotes]=useState<Record<string,string>>({});
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [loading,setLoading]=useState(false);
  const retryFocus=useCaseRetryFocus(loading,error);
  const [reviewingId,setReviewingId]=useState<string|null>(null);
  const [uncertainIds,setUncertainIds]=useState<string[]>([]);
  const [checkingId,setCheckingId]=useState<string|null>(null);
  const checkLock=useRef(false);
  const uncertainControls=useRef(new Map<string,HTMLButtonElement>());
  const confirmedNotice=useRef<HTMLParagraphElement>(null);
  const focusIntent=useRef<{id:string;origin:HTMLElement}|null>(null);
  const rememberFocus=(id:string,origin:HTMLElement)=>{
    if(document.activeElement===origin)focusIntent.current={id,origin};
  };
  useLayoutEffect(()=>{
    const next=focusIntent.current;
    if(!next||loading||reviewingId||checkingId)return;
    const target=uncertainIds.includes(next.id)?uncertainControls.current.get(next.id):confirmedNotice.current;
    if(!target)return;
    focusIntent.current=null;
    if(document.activeElement===document.body||document.activeElement===next.origin)target.focus();
  },[loading,reviewingId,checkingId,uncertainIds,notice]);
  const clearUncertain=(id:string)=>setUncertainIds(old=>old.filter(item=>item!==id));
  const reviewLock=useRef(false);
  const currentItems=admin&&visibleIdentity===identity?items:[];

  const load=async()=>{
    if(!admin)return;
    const requestedBy=identity;
    const requestId=++requestSerial.current;
    setLoading(true);setError('');
    try{
      const response=await get<{items:RepairCase[]}>('/api/admin/tech/repair-cases');
      if(requestId!==requestSerial.current||identityRef.current!==requestedBy)return;
      if(!Array.isArray(response?.items))throw new Error('Некорректный ответ очереди проверки');
      setItems(response.items);
      return response.items;
    }catch(e:any){
      if(requestId!==requestSerial.current||identityRef.current!==requestedBy)return;
      setItems([]);
      setError(e?.message||'Ошибка загрузки кейсов');
    }finally{
      if(requestId===requestSerial.current&&identityRef.current===requestedBy)setLoading(false);
    }
  };
  useEffect(()=>{
    // Pending moderation includes unreviewed, private specialist details.
    // Invalidate old requests immediately when the signed-in user changes.
    requestSerial.current++;
    retryFocus.reset();
    setVisibleIdentity(identity);setItems([]);setNotes({});
    setError('');setNotice('');setReviewingId(null);setUncertainIds([]);setCheckingId(null);focusIntent.current=null;reviewLock.current=false;checkLock.current=false;
    if(admin)void load();
    else setLoading(false);
  },[identity]); // eslint-disable-line

  const review=async(id:string,approve:boolean,origin:HTMLElement)=>{
    if(!admin||reviewLock.current||checkLock.current||reviewingId||uncertainIds.includes(id)||loading||currentItems.find(x=>x.id===id)?.author_id===me?.id)return;
    const note=(notes[id]??'').trim();
    if(approve&&note.length<10){
      setError('Для одобрения необходимо основание проверки не менее 10 символов.');
      return;
    }
    if(!approve&&!window.confirm('Отклонить технический кейс №'+id+'? '+(note?'Основание: '+note:'Основание не указано.')))return;
    const requestedBy=identity;
    const originHadFocus=document.activeElement===origin;
    reviewLock.current=true;setReviewingId(id);setError('');setNotice('');
    try{
      const receipt=await post('/api/admin/tech/repair-cases/'+id+'/review',{approve,note});
      if(identityRef.current!==requestedBy)return;
      if(!caseReviewReceipt(receipt,id,approve))throw new Error('Решение в ответе не совпадает с запросом');
      setItems(old=>old.filter(item=>item.id!==id));
      setNotes(old=>{const next={...old};delete next[id];return next;});
      setNotice(approve?'Кейс одобрен после проверки.':'Кейс отклонён.');
      await load();
    }catch(e:any){
      if(identityRef.current===requestedBy){
        if(originHadFocus&&(document.activeElement===document.body||document.activeElement===origin))focusIntent.current={id,origin};
        setUncertainIds(old=>old.includes(id)?old:[...old,id]);
        const fresh=await load();
        if(identityRef.current!==requestedBy)return;
        if(fresh?.some(x=>x.id===id)){clearUncertain(id);setNotice('Кейс №'+id+' по свежей очереди ещё ожидает проверки. Проверьте данные перед новым решением.');}
      }
    }finally{
      if(identityRef.current===requestedBy){reviewLock.current=false;setReviewingId(null);}
    }
  };
  if(!admin)return <main><Back to="tech/codes"/><h1>Модерация технических кейсов</h1>
    <p className="note">Проверка и публикация кейсов доступны только администратору.</p></main>;
  return <main>
    <Back to="tech/codes" />
    <h1>Модерация технических кейсов</h1>
    <p className="sub">Проверяй фактическую применяемость и происхождение информации. Отклоняй неподтверждённые решения, чужие документы и персональные данные.</p>
    {error&&<div className="banner warn" role="alert">{error}
      <button type="button" className="btn ghost small" ref={retryFocus.button} disabled={loading||!!reviewingId}
        onClick={()=>{retryFocus.begin();void load();}}>Повторить загрузку очереди</button>
    </div>}
    {notice&&<p role="status" className="note" tabIndex={-1} ref={confirmedNotice}>{notice}</p>}
    {uncertainIds.map(id=><div key={id} className="banner warn stack">
      <p role="status" className="note">Исход решения по кейсу №{id} не подтверждён. Отсутствие в очереди не доказывает одобрение или отклонение; повторная запись этого решения заблокирована.</p>
      <button type="button" className="btn ghost small" aria-label={'Сверить очередь повторно · кейс №'+id}
        ref={node=>{if(node)uncertainControls.current.set(id,node);else uncertainControls.current.delete(id);}}
        disabled={loading||!!reviewingId||!!checkingId}
        onClick={async e=>{
          if(checkLock.current||reviewLock.current)return;
          rememberFocus(id,e.currentTarget);
          const requestedBy=identity;
          checkLock.current=true;setCheckingId(id);
          try{
            const fresh=await load();
            if(identityRef.current===requestedBy&&fresh?.some(x=>x.id===id)){
              clearUncertain(id);setNotice('Кейс №'+id+' ещё ожидает проверки. Проверьте данные перед новым решением.');
            }
          }finally{
            if(identityRef.current===requestedBy){checkLock.current=false;setCheckingId(null);}
          }
        }}>Сверить очередь повторно</button>
    </div>)}
    {loading&&<div className="empty" role="status">Обновляем очередь технических кейсов…</div>}
    {!currentItems.length&&!loading&&!error&&<div className="empty" tabIndex={-1} ref={retryFocus.target}>Кейсов на проверке нет</div>}
    {currentItems.map((item,index)=><section key={item.id} className="card stack" style={{overflowWrap:'anywhere',minWidth:0}}>
      <h3 ref={index===0?retryFocus.target:undefined} tabIndex={index===0?-1:undefined}>{item.make} {item.model} · {caseIdentityLabel(item)}</h3>
      <span className="note">Кейс №{item.id}{item.created_at&&<> · <CaseTime label="поступил" value={item.created_at}/></>}</span>
      {item.author_id===me?.id&&<p className="note">Ваш кейс. Нужен другой администратор.</p>}
      <span className="label">Симптомы</span><p style={{whiteSpace:'pre-wrap'}}>{item.symptoms}</p>
      <span className="label">Проверки</span><p style={{whiteSpace:'pre-wrap'}}>{item.checks_performed}</p>
      <span className="label">Исправление</span><p style={{whiteSpace:'pre-wrap'}}>{item.verified_fix}</p>
      <span className="note">{item.provenance_note}</span>
      <textarea className="field" placeholder="Основание решения (обязательно для одобрения)" aria-label={'Основание проверки '+item.id}
        maxLength={1000} disabled={!!reviewingId||uncertainIds.includes(item.id)||item.author_id===me?.id}
        value={notes[item.id]??''} onChange={(e)=>setNotes(x=>({...x,[item.id]:e.target.value}))}/>
      <span className="note">Для одобрения — не менее 10 символов. Для отклонения укажите причину, если она известна.</span>
      <div className="row">
        <button className="btn technical-case-primary" disabled={loading||!!reviewingId||!!checkingId||uncertainIds.includes(item.id)||item.author_id===me?.id||(notes[item.id]??'').trim().length<10}
          onClick={e=>void review(item.id,true,e.currentTarget)}>{reviewingId===item.id?'Проверяем…':'Одобрить'}</button>
        <button className="btn ghost" disabled={loading||!!reviewingId||!!checkingId||uncertainIds.includes(item.id)||item.author_id===me?.id}
          onClick={e=>void review(item.id,false,e.currentTarget)}>Отклонить</button>
      </div>
    </section>)}
  </main>;
}
