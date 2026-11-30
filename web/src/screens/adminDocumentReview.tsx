import {useLayoutEffect,useRef,useState} from 'react';
import {get,getToken} from '../api.ts';
import {useMe} from '../ui.tsx';
import {decodeInvoiceReviewList,documentReviewEnabled,documentReviewPath,invoiceReviewLabels,type InvoiceReviewList} from './adminDocumentReviewView.ts';

export function AdminDocumentReview(){
  const {me,mode}=useMe();
  const token=getToken();
  if(!token||!me?.roles.includes('admin')||mode!=='admin')return null;
  return <DocumentReviewPanel key={me.id+':'+token} token={token}/>;
}

function DocumentReviewPanel({token}:{token:string}){
  const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false);
  const [data,setData]=useState<InvoiceReviewList|null>(null),[error,setError]=useState('');
  const epoch=useRef(0),mounted=useRef(false),flight=useRef(false);
  const current=(n:number)=>mounted.current&&epoch.current===n&&getToken()===token&&document.visibilityState==='visible';

  useLayoutEffect(()=>{
    mounted.current=true;
    function invalidate(){
      ++epoch.current;flight.current=false;setEnabled(false);setData(null);setBusy(false);setError('');
    }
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
    window.addEventListener('traksos-auth-external-change',invalidate);
    window.addEventListener('traksos-auth-expired',invalidate);
    return ()=>{
      mounted.current=false;++epoch.current;flight.current=false;
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('traksos-auth-external-change',invalidate);
      window.removeEventListener('traksos-auth-expired',invalidate);
    };
  },[token]);

  async function load(){
    const n=epoch.current;
    if(!enabled||flight.current||!current(n))return;
    flight.current=true;setBusy(true);setError('');setData(null);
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

  if(!enabled||getToken()!==token)return null;
  return <section className="card stack" aria-label="Контроль выставления счетов">
    <b>Контроль выставления счетов</b>
    <p className="note">Локальный журнал Точки. Не подтверждает наличие дубля в банке или поступление денег. Повторное выставление и изменение статуса здесь недоступны.</p>
    <button type="button" className="btn ghost small" onClick={()=>void load()} disabled={busy}>{data?'Обновить список':'Загрузить счета для проверки'}</button>
    {busy&&<p role="status">Загрузка…</p>}
    {error&&<p className="banner warn" role="alert">{error}</p>}
    {data&&<>
      {data.localListTruncated&&<p className="banner warn">Показаны только первые 100 записей локального списка.</p>}
      {!data.items.length&&<p className="note">В локальном списке нет обнаруженных сигналов. Полнота банковских данных не подтверждена.</p>}
      {data.items.map(item=><div className="stack" key={item.paymentId}>
        <b>{item.reasons.map(reason=>invoiceReviewLabels[reason]).join(' · ')}</b>
        <span className="note">Создано локально: {new Date(item.createdAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК</span>
        <span className="note" style={{overflowWrap:'anywhere'}}>Заявка: {item.orderId}</span>
        <span className="note" style={{overflowWrap:'anywhere'}}>Платёж: {item.paymentId}</span>
      </div>)}
      <p className="note">Совпадение суммы может быть законным. Решение принимается после проверки первичных документов.</p>
    </>}
  </section>;
}
