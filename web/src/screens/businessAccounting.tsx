import {useEffect,useRef,useState} from 'react';
import {get,post,onEvent,authedImage,getSessionEpoch,ApiError} from '../api.ts';
import {Back} from '../ui.tsx';

const root='/api/accounting';
type Context={id:string;name:string;kind:'station'|'fleet'};
type Grant={id:string;center:string;name:string;accepted:boolean;mine:boolean;employee:string;suffix:string};
type Snapshot={centers:Context[];grants:Grant[];setup:boolean;fleet:boolean;bank:boolean};
type Report={net:string;bankNet:string;rows:{number:string;date:string;kind:string;method:string;amount:string;settled:string|null;document:string|null}[]};
const label:Record<string,string>={cash:'Наличные',online:'Онлайн',other:'Прочее',invoice:'По счёту',unknown:'Способ не указан'};
function money(value:string){
  const n=BigInt(value),v=n<0n?-n:n;
  return (n<0n?'−':'')+(v/100n).toLocaleString('ru-RU')+','+String(v%100n).padStart(2,'0')+' ₽';
}
const date=(v:string)=>new Date(v).toLocaleDateString('ru-RU',{timeZone:'Europe/Moscow'});
const errorText=(e:unknown)=>e instanceof ApiError&&e.status===403?'Нет доступа. Проверьте назначение.':'Не удалось получить данные. Проверьте связь и повторите.';
function useRead<T>(url:string){
  const [result,set]=useState<{url:string;data?:T;error?:string}>({url:''});
  const [version,bump]=useState(0);
  useEffect(()=>{
    let alive=true,seq=0;
    const epoch=getSessionEpoch();
    const reset=()=>{seq++;set({url:''})};
    const refresh=async()=>{
      if(document.hidden||!navigator.onLine||epoch!==getSessionEpoch()){reset();return;}
      const request=++seq;
      const valid=()=>alive&&request===seq&&epoch===getSessionEpoch();
      try{
        const data=await get<T>(url);
        if(valid())set({url,data});
      }catch(e){if(valid())set({url,error:errorText(e)})}
    };
    const reload=()=>{reset();void refresh()};
    const off=onEvent(e=>{if(['accounting_access','fleet_staff','connection_restored'].includes(e.type))reload()});
    const clear=['offline','traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
    clear.forEach(name=>window.addEventListener(name,reset));
    document.addEventListener('visibilitychange',reload);
    window.addEventListener('online',reload);
    const interval=window.setInterval(refresh,20000);
    void refresh();
    return ()=>{alive=false;off();clear.forEach(name=>window.removeEventListener(name,reset));
      document.removeEventListener('visibilitychange',reload);window.removeEventListener('online',reload);clearInterval(interval)};
  },[url,version]);
  const current=result.url===url?result:undefined;
  return {data:current?.data,reload:()=>{set({url:''});bump(n=>n+1)},status:current?.error?
    <div role="alert">{current.error} <button className="btn ghost" onClick={()=>bump(n=>n+1)}>Повторить</button></div>:
    !current?.data?<span role="status">{navigator.onLine?'Проверяем доступ…':'Нет связи. Данные скрыты.'}</span>:null};
}

function Download({path,name,title}:{path:string;name:string;title:string}){
  const pending=useRef<AbortController|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(false);
  useEffect(()=>()=>{pending.current?.abort();pending.current=null},[path]);
  return <div><button className="btn ghost small" disabled={busy} onClick={async()=>{
    if(pending.current)return;
    const ctrl=new AbortController();pending.current=ctrl;setBusy(true);setError(false);
    try{
      const url=await authedImage(path,{signal:ctrl.signal,allowedMimeTypes:name.endsWith('.csv')?
        ['text/csv','text/csv; charset=utf-8','text/csv;charset=utf-8']:['application/pdf']});
      try{
        if(!ctrl.signal.aborted&&!document.hidden){
          const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
        }
      }finally{setTimeout(()=>URL.revokeObjectURL(url),30000)}
    }catch{if(!ctrl.signal.aborted)setError(true)}
    finally{if(pending.current===ctrl){pending.current=null;setBusy(false)}}
  }}>{busy?'Загружаем…':title}</button>{error&&<p role="alert">Файл недоступен. Проверьте связь и права доступа.</p>}</div>;
}
function Register({context,bank}:{context:Context;bank:boolean}){
  const [month,setMonth]=useState(()=>new Date(Date.now()+10800000).toISOString().slice(0,7));
  const [mode,setMode]=useState('all');
  const path=root+'/'+context.kind+'/'+context.id;
  const url=path+'/report?mode='+mode+'&month='+encodeURIComponent(month);
  const {data,status}=useRead<Report>(url);
  const [limit,more]=useState(50);
  return <section className="card stack"><h2>{context.name}</h2>
    <label>Месяц по Москве<input className="field" type="month" min="2000-01" max="2099-12" value={month}
      onChange={e=>{if(e.target.value){setMonth(e.target.value);more(50)}}}/></label>
    <div className="row" style={{flexWrap:'wrap'}}>{[['all','Общий реестр'],['bank','Расчётный счёт']].map(([key,title])=>
      <button key={key} className="chip" aria-pressed={key===mode} onClick={()=>{setMode(key);more(50)}}>{title}</button>)}</div>
    <span className="note">{mode==='bank'?'Только сверенные строки выписки за месяц по дате банка. Наличные, карты и прочие переводы сюда не входят.':
      context.kind==='fleet'?'Выставленные счета с подтверждённой привязкой к компании по месяцу выставления. Оплата учитывается после сверки.':
      'Счета и операции СТО по дате записи. Сумма счёта повторно в поступления не включается.'}</span>
    {status}
    {data&&(data.rows.length===0?<p className="empty">{mode==='bank'?'Сверенных записей выписки за месяц нет. Это не подтверждает отсутствие оплат.':'За этот месяц доступных записей нет.'}</p>:<>
      <b>{context.kind==='fleet'?'Сверено по счетам':'Поступления за вычетом возвратов'} · {money(data.net)}</b>
      {mode==='all'&&context.kind==='station'&&<span>Из них сверено по выписке · {money(data.bankNet)}</span>}
      <Download key={url} path={url+'&output=csv'} name={context.kind+'-'+mode+'-'+month+'.csv'} title={'Скачать реестр CSV ('+data.rows.length+')'}/>
      {data.rows.slice(0,limit).map((row,i)=><article className="card stack" key={url+':'+i}>
        <b>{row.kind==='refund'?'Возврат':row.kind==='receipt'?(context.kind==='fleet'?'Оплата':'Поступление'):'Счёт'} № {row.number} · {money(row.amount)}</b>
        <span>{date(mode==='bank'?row.settled!:row.date)} · {row.settled?'Сверено по выписке':label[row.method]??'Не определено'}</span>
        {row.document&&(bank?<Download path={path+'/pdf/'+row.document} name={'invoice-'+row.document+'.pdf'} title="Скачать счёт PDF"/>:
          <span className="note">Загрузка PDF из банка не подключена.</span>)}
      </article>)}
      {data.rows.length>limit&&<button className="btn ghost" onClick={()=>more(limit+50)}>Показать ещё</button>}
    </>)}
  </section>;
}
function Fleet({bank}:{bank:boolean}){
  const {data,status}=useRead<{contexts:{role:string;organizationId:string;name:string}[]}>('/api/fleet/staff');
  return <>{status}{data?.contexts.map(c=>c.role==='accountant'?
    <Register key={c.organizationId} bank={bank} context={{kind:'fleet',name:c.name,id:c.organizationId}}/>:
    c.role==='owner'?<a key={c.organizationId} href="#/fleet-staff" className="btn ghost">Пригласить бухгалтера автопарка</a>:null)}</>;
}
export function BusinessAccounting(){
  const {data,status,reload}=useRead<Snapshot>(root);
  const lock=useRef(false);
  const [busy,setBusy]=useState(false),[note,setNote]=useState('');
  async function send(path:string,body={}){
    if(lock.current)return;
    lock.current=true;setBusy(true);setNote('');
    try{await post(root+path,body);setNote('Изменения сохранены.');reload()}
    catch(e){setNote(e instanceof ApiError&&[400,403,409].includes(e.status)?e.message:'Ответ не получен. Проверьте список перед повтором.');reload()}
    finally{lock.current=false;setBusy(false)}
  }
  return <main className="stack"><Back to="profile"/><h1>Бухгалтерия и документы</h1>
    <span className="note">Назначение даёт доступ только к чтению и скачиванию. Выход из раздела сохраняет назначение.</span>
    {note&&<p role="status">{note}</p>}{status}
    {data&&<>
      {data.setup&&<button className="btn" disabled={busy} onClick={()=>{if(confirm('Создать рабочее пространство компании для приглашения сотрудников?'))void send('/fleet/start')}}>Создать рабочее пространство компании</button>}
      {data.fleet&&<Fleet bank={data.bank}/>}
      {data.centers.map(c=><section className="card stack" key={c.id}><h2>{c.name} · Бухгалтер СТО</h2>
        <form className="stack" onSubmit={e=>{e.preventDefault();const phone=new FormData(e.currentTarget).get('phone');
          if(confirm('Пригласить бухгалтера по номеру '+phone+'? После принятия будут доступны реестры этой СТО.'))void send('/station/'+c.id+'/invite',{phone})}}>
          <label>Телефон сотрудника · приглашение действует 24 часа<input name="phone" className="field" required type="tel" maxLength={30}/></label>
          <button className="btn" disabled={busy}>Пригласить бухгалтера</button>
        </form>
        {data.grants.filter(g=>g.center===c.id&&!g.mine).map(g=><div key={g.id}>
          {g.employee} · …{g.suffix} · {g.accepted?'Доступ открыт':'Ждём принятия'}
          <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm('Отозвать доступ или приглашение?'))void send('/grants/'+g.id+'/end')}}>Отозвать</button></div>)}
        <Register context={{...c,kind:'station'}} bank={false}/>
      </section>)}
      {data.grants.filter(g=>g.mine).map(g=><section className="card stack" key={g.id}>
        {g.accepted?<Register context={{kind:'station',id:g.center,name:g.name}} bank={false}/>:<>
          <b>{g.name} приглашает вас бухгалтером СТО</b>
          <button className="btn" disabled={busy} onClick={()=>void send('/grants/'+g.id+'/accept')}>Принять приглашение</button></>}
        <button className="btn ghost" disabled={busy} onClick={()=>{if(confirm(g.accepted?'Завершить назначение?':'Отклонить приглашение?'))void send('/grants/'+g.id+'/end')}}>{g.accepted?'Завершить назначение':'Отклонить'}</button>
      </section>)}
      {!data.centers.length&&!data.grants.length&&!data.setup&&<a href="#/profile">Вернуться в личный профиль</a>}
    </>}
  </main>;
}
