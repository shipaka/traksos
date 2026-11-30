import {useLayoutEffect,useRef,useState} from 'react';
import {ApiError,get,getToken,post} from '../api.ts';
import {useMe} from '../ui.tsx';
import {decodeInvoiceReviewList,documentReviewEnabled,documentReviewPath,invoiceReviewLabels,type InvoiceReviewList} from './adminDocumentReviewView.ts';

import {decisionLabels,decodeDecisionHistory,decodeDecisionReceipt,makePendingDecision,matchesPending,type Decision,type DecisionHistory,type PendingDecision} from './adminDocumentDecisionView.ts';

export function AdminDocumentReview(){
  const {me,mode}=useMe();
  const token=getToken();
  if(!token||!me?.roles.includes('admin')||mode!=='admin')return null;
  return <DocumentReviewPanel key={me.id+':'+token} token={token} actorId={me.id}/>;
}

function DocumentReviewPanel({token,actorId}:{token:string;actorId:string}){
  const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false);
  const [data,setData]=useState<InvoiceReviewList|null>(null),[error,setError]=useState('');
  const [detail,setDetail]=useState<DecisionHistory|null>(null),[choice,setChoice]=useState<Decision>('investigate');
  const [confirmed,setConfirmed]=useState(false),[notice,setNotice]=useState('');
  const [pending,setPending]=useState<PendingDecision|null>(null);
  const pendingRef=useRef<PendingDecision|null>(null);
  function remember(p:PendingDecision|null){pendingRef.current=p;setPending(p);}
  const epoch=useRef(0),mounted=useRef(false),flight=useRef(false);
  const current=(n:number)=>mounted.current&&epoch.current===n&&getToken()===token&&document.visibilityState==='visible';

  useLayoutEffect(()=>{
    mounted.current=true;
    function invalidate(){
      ++epoch.current;flight.current=false;setEnabled(false);setData(null);setBusy(false);setError('');setDetail(null);setConfirmed(false);setNotice('');
    }
    function authChanged(){invalidate();remember(null);}
    function check(){
      invalidate();
      if(getToken()!==token||document.visibilityState!=='visible')return;
      const n=epoch.current;
      void get<unknown>(documentReviewPath+'/capability').then(v=>{
        if(current(n))setEnabled(documentReviewEnabled(v));
      }).catch(()=>{if(current(n))setEnabled(false);});
    }
    check();
    document.addEventListener('visibilitychange',check);
    window.addEventListener('traksos-auth-external-change',authChanged);
    window.addEventListener('traksos-auth-expired',authChanged);
    return ()=>{
      mounted.current=false;++epoch.current;flight.current=false;
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('traksos-auth-external-change',authChanged);
      window.removeEventListener('traksos-auth-expired',authChanged);
    };
  },[token]);

  async function load(){
    const n=epoch.current;
    if(!enabled||flight.current||!current(n))return;
    flight.current=true;setBusy(true);setError('');setData(null);setDetail(null);setConfirmed(false);setNotice('');
    try{
      const response=await get<unknown>(documentReviewPath+'?limit=100');
      if(current(n))setData(decodeInvoiceReviewList(response));
    }catch{
      if(current(n)){
        setData(null);
        setError('Не удалось получить актуальные данные проверки. Повторите загрузку.');
      }
    }finally{
      if(current(n)){flight.current=false;setBusy(false);}
    }
  }


  async function openHistory(paymentId:string){
    const n=epoch.current;
    if(!enabled||flight.current||!current(n)||(pendingRef.current&&pendingRef.current.paymentId!==paymentId))return;
    flight.current=true;setBusy(true);setError('');setDetail(null);setConfirmed(false);setNotice('');
    try{
      const history=decodeDecisionHistory(await get<unknown>(documentReviewPath+'/'+paymentId+'/history'),paymentId);
      if(!current(n))return;
      setDetail(history);setChoice('investigate');
      const p=pendingRef.current;
      if(p&&history.history.some(row=>matchesPending(row,p))){
        remember(null);setNotice('Ранее отправленное решение найдено в истории.');
      }
    }catch{if(current(n))setError('Не удалось получить историю проверки. Действия недоступны.');}
    finally{if(current(n)){flight.current=false;setBusy(false);}}
  }

  async function submit(retry=false){
    const n=epoch.current;
    if(!enabled||flight.current||!current(n))return;
    let p=pendingRef.current;
    if(retry){
      if(!p||p.actorId!==actorId)return;
    }else{
      if(p||!detail||!confirmed)return;
      try{
        const bytes=crypto.getRandomValues(new Uint8Array(16));
        bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
        const h=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
        p=makePendingDecision(detail,actorId,choice,[h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-'));
      }catch{setError('Не удалось подготовить решение. Загрузите историю заново.');return;}
      remember(p);
    }
    const sent=p;
    if(!sent)return;
    flight.current=true;setBusy(true);setError('');setNotice('');setConfirmed(false);setDetail(null);
    try{
      const result=await post<unknown>(documentReviewPath+'/'+sent.paymentId+'/decision',sent.input);
      if(!current(n))return;
      decodeDecisionReceipt(result,sent);
      remember(null);setNotice('Решение зарегистрировано в журнале. Загрузите историю для просмотра.');
    }catch(e){
      if(!current(n))return;
      if(e instanceof ApiError&&e.status===409&&['review_evidence_changed','review_history_changed'].includes(e.code)){
        remember(null);setError('Исходные данные или история изменились. Получите актуальную историю перед новым решением.');
      }else{
        setError('Результат не подтверждён. Проверьте историю или повторите только тот же запрос.');
      }
    }finally{if(current(n)){flight.current=false;setBusy(false);}}
  }

  if(!enabled||getToken()!==token)return null;
  return <section className="card stack" aria-label="Контроль выставления счетов">
    <b>Контроль выставления счетов</b>
    <p className="note">Локальный журнал Точки. Не подтверждает наличие дубля в банке или поступление денег. Повторное выставление и изменение статуса здесь недоступны.</p>
    <button type="button" className="btn ghost small" onClick={()=>void load()} disabled={busy||!!pending}>{data?'Обновить список':'Загрузить счета для проверки'}</button>
    {busy&&<p role="status">Загрузка…</p>}
    {error&&<p className="banner warn" role="alert">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {pending&&<div className="card stack">
      <b>Результат записи не подтверждён</b>
      <span className="note" style={{overflowWrap:'anywhere'}}>Платёж: {pending.paymentId}</span>
      <span className="note">{decisionLabels[pending.input.decision]}. Не создавайте новое решение, пока не проверите это.</span>
      <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void openHistory(pending.paymentId)}>Проверить историю</button>
      <button type="button" className="btn small" disabled={busy} onClick={()=>void submit(true)}>Повторить тот же запрос</button>
      <p className="note">Не закрывайте раздел до подтверждения. После перезагрузки найдите запись в истории вручную.</p>
    </div>}
    {data&&<>
      {data.localListTruncated&&<p className="banner warn">Показаны только первые 100 записей локального списка.</p>}
      {!data.items.length&&<p className="note">В локальном списке нет обнаруженных сигналов. Полнота банковских данных не подтверждена.</p>}
      {data.items.map(item=><div className="stack" key={item.paymentId}>
        <b>{item.reasons.map(reason=>invoiceReviewLabels[reason]).join(' · ')}</b>
        <span className="note">Создано локально: {new Date(item.createdAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК</span>
        <span className="note" style={{overflowWrap:'anywhere'}}>Заявка: {item.orderId}</span>
        <span className="note" style={{overflowWrap:'anywhere'}}>Платёж: {item.paymentId}</span>
        <button type="button" className="btn ghost small" disabled={busy||!!pending} onClick={()=>void openHistory(item.paymentId)}>История и решение</button>
      </div>)}
      <p className="note">Совпадение суммы может быть законным. Решение принимается после проверки первичных документов.</p>
    </>}
    {detail&&<div className="card stack">
      <b>История проверки счёта</b>
      <span className="note" style={{overflowWrap:'anywhere'}}>Платёж: {detail.paymentId}</span>
      <p className="note">{detail.reasons.length?detail.reasons.map(r=>invoiceReviewLabels[r]).join(' · '):'Сейчас локальные сигналы не обнаружены. Это не подтверждение состояния в банке.'}</p>
      {detail.groupTruncated&&<p className="banner warn">Группа счетов превышает предел проверки. Новое решение недоступно.</p>}
      {!detail.history.length&&<p className="note">Ранее зарегистрированных решений нет.</p>}
      {detail.history.map(row=><div className="stack" key={row.id}>
        <b>{decisionLabels[row.decision]}</b>
        <span className="note">{new Date(row.createdAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК · запись №{row.id}</span>
        <span className="note" style={{overflowWrap:'anywhere'}}>Сотрудник: {row.actorId??'Не установлен'}</span>
        <span className="note">{row.evidenceVersion===detail.evidenceVersion?'Относится к текущему локальному состоянию':'Относится к более раннему или неполному состоянию'}</span>
      </div>)}
      {detail.historyTruncated&&<p className="note">Показана только последняя часть истории.</p>}
      {!pending&&detail.evidenceVersion&&detail.reasons.length>0&&<>
        <label className="stack">Решение сотрудника
          <select className="field" disabled={busy} value={choice} onChange={e=>{setChoice(e.target.value as Decision);setConfirmed(false);}}>
            {Object.entries(decisionLabels).map(([id,label])=><option key={id} value={id}>{label}</option>)}
          </select>
        </label>
        <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/> Подтверждаю запись наблюдения в журнале.</label>
        <p className="note">Запись не закрывает случай, не подтверждает оплату и не отправляет запрос в банк.</p>
        <button type="button" className="btn small" disabled={busy||!confirmed} onClick={()=>void submit()}>Записать решение</button>
      </>}
      <button type="button" className="btn ghost small" disabled={busy} onClick={()=>{setDetail(null);setConfirmed(false);}}>Закрыть историю</button>
    </div>}
  </section>;
}
