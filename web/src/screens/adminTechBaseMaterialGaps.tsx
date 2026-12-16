import { useLayoutEffect,useRef,useState } from 'react';
import { api,authedImage,getSessionEpoch,getToken } from '../api.ts';
import { useMe } from '../ui.tsx';
import { focusMaterialGaps,materialGapService,type MaterialGap,type MaterialGapSort } from './adminTechBaseGapFocus.ts';

const journal='/api/admin/techbase/material-gaps';
const code=/^[a-z0-9][a-z0-9_-]{1,63}$/;
type Row=MaterialGap;
type Page={rows:Row[];offset:number;next:number|null};
function parse(raw:unknown,offset:number):Page{
 if(!raw||typeof raw!=='object')throw Error('journal');
 const {items,nextOffset}=raw as {items?:unknown;nextOffset?:unknown};
 if(!Array.isArray(items)||items.length>500||
    !(nextOffset===null||(items.length===500&&nextOffset===offset+500&&nextOffset<=999999)))throw Error('page');
 const used=new Set<string>();
 const rows=items.map((r):Row=>{
  if(!r||typeof r!=='object')throw Error('row');
  const {brand_key:brand,model_key:model,model_year:year,service}=r;
  if(typeof brand!=='string'||!code.test(brand)||typeof model!=='string'||!code.test(model)||
    typeof year!=='number'||!Number.isInteger(year)||year<1900||year>2100||
    typeof service!=='string'||!/^[a-z][a-z_]{1,39}$/.test(service))throw Error('row');
  const k=[brand,model,year,service].join(':');
  if(used.has(k))throw Error('row');used.add(k);
  return {brand,model,year,service};
 });
 return {rows,offset,next:nextOffset as number|null};
}
export function AdminTechBaseMaterialGaps(){
 const {me,mode}=useMe(),token=getToken(),epoch=getSessionEpoch();
 if(!me?.roles.includes('admin')||mode!=='admin'||!token)return null;
 return <Journal key={JSON.stringify([me.id,epoch])} token={token} epoch={epoch}/>;
}
function Journal({token,epoch}:{token:string;epoch:number}){
 const [page,setPage]=useState<Page|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [start,setStart]=useState(0),[requested,setRequested]=useState(0),[revoked,setRevoked]=useState(false);
 const [service,setService]=useState(''),[sort,setSort]=useState<MaterialGapSort>('catalog');
 const focus=page?focusMaterialGaps(page.rows,service,sort):null;
 const shown=focus?.visible??[];
 const active=useRef(false),running=useRef<AbortController|null>(null);
 const current=()=>active.current&&getToken()===token&&getSessionEpoch()===epoch;
 useLayoutEffect(()=>{
  active.current=true;
  const invalidate=()=>{running.current?.abort();running.current=null;active.current=false;setPage(null);setBusy(false);setError('');setRevoked(true);};
  const events=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
  events.forEach(e=>window.addEventListener(e,invalidate));
  return ()=>{active.current=false;running.current?.abort();events.forEach(e=>window.removeEventListener(e,invalidate));};
 },[]);
 const act=async(run:(controller:AbortController)=>Promise<void>,failure:string)=>{
  if(!current()||running.current)return;
  const controller=running.current=new AbortController();
  setBusy(true);setError('');
  try{await run(controller);}
  catch{if(current()&&!controller.signal.aborted)setError(failure);}
  finally{if(running.current===controller){running.current=null;if(current())setBusy(false);}}
 };
 const load=(offset:number)=>void act(async controller=>{
  setRequested(offset);setStart(0);setService('');setPage(null);
  const raw=await api<unknown>('GET',journal+'?offset='+offset,undefined,{signal:controller.signal});
  if(current()&&!controller.signal.aborted)setPage(parse(raw,offset));
 },'Не удалось прочитать журнал. Повторите загрузку.');
 const download=()=>{if(!page?.rows.length)return;const offset=page.offset;
  void act(async controller=>{
   // Reuse the same authenticated, session-bound blob transport as attachments.
   const url=await authedImage(journal+'/export?offset='+offset,{
    signal:controller.signal,allowedMimeTypes:['text/csv','text/csv;charset=utf-8','text/csv; charset=utf-8']});
   if(!current()||controller.signal.aborted){URL.revokeObjectURL(url);return;}
   const a=document.createElement('a');a.href=url;a.download='traksos-probely-'+(offset+1)+'.csv';
   document.body.append(a);
   try{a.click();}finally{a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
  },'Не удалось сохранить CSV. Повторите выгрузку.');
 };
 if(revoked)return null;
 return <details className="card">
  <summary>Пробелы ТехБазы</summary>
  <div className="stack" style={{minWidth:0,overflowWrap:'anywhere'}}>
   <p className="note">Подтверждённые запросы на материалы. Только машина, год и вид работы. Без данных клиентов и заявок.</p>
   <div className="row" style={{flexWrap:'wrap'}}>
    <button type="button" className="btn ghost" aria-disabled={busy} onClick={()=>load(page?.offset??requested)}>{page?'Обновить эту часть':'Загрузить журнал пробелов'}</button>
    {page&&page.rows.length>0&&<button type="button" className="btn ghost" aria-disabled={busy} onClick={download}>Скачать CSV этой части</button>}
   </div>
   {busy&&<span role="status">Загружаем…</span>}
   {error&&<span role="alert">{error}</span>}
   {page&&<>
    {page.rows.length===0
     ?<p role="status">{page.offset===0?'Подтверждённых пробелов пока нет.':'Эта часть больше недоступна. Вернитесь к предыдущей.'}</p>
     :<>
      <div className="row" style={{flexWrap:'wrap'}}>
       <label>Вид работы <select value={service} onChange={event=>{setService(event.target.value);setStart(0);}}>
        <option value="">Все виды</option>
        {focus?.options.map(label=><option key={label} value={label}>{label}</option>)}
       </select></label>
       <label>Порядок <select value={sort} onChange={event=>{setSort(event.target.value==='coverage'?'coverage':'catalog');setStart(0);}}>
        <option value="catalog">По каталогу</option>
        <option value="coverage">Сначала больше пробелов</option>
       </select></label>
      </div>
      <p className="note">Фильтр и порядок действуют на эту часть журнала. Приоритет — по числу разных видов работ для машины и года, не по числу обращений. CSV включает всю часть без фильтра.</p>
      <p className="note" role="status">{shown.length?`Показано ${start+1}–${Math.min(start+25,shown.length)} из ${shown.length}.`:'В этой части нет записей с выбранным фильтром.'}</p>
      <ul className="stack" aria-label="Подтверждённые пробелы" style={{paddingInlineStart:'1.2em'}}>
       {shown.slice(start,start+25).map(r=><li key={[r.brand,r.model,r.year,r.service].join(':')}>
        <b>{r.brand} · {r.model}</b><br/><span>{r.year} · {materialGapService(r.service)}</span>
        {sort==='coverage'&&<small> · Видов работ с пробелами: {focus?.count(r)}</small>}
       </li>)}
      </ul>
      <div className="row" style={{flexWrap:'wrap'}}>
       {start>0&&<button type="button" className="btn ghost" onClick={()=>setStart(start-25)}>Предыдущие 25</button>}
       {start+25<shown.length&&<button type="button" className="btn ghost" onClick={()=>setStart(start+25)}>Следующие 25</button>}
      </div>
     </>}
    <div className="row" style={{flexWrap:'wrap'}}>
     {page.offset>0&&<button type="button" className="btn ghost" aria-disabled={busy} onClick={()=>load(page.offset-500)}>Предыдущая часть журнала</button>}
     {page.next!==null&&<button type="button" className="btn ghost" aria-disabled={busy} onClick={()=>load(page.next!)}>Следующая часть журнала</button>}
    </div>
   </>}
  </div>
 </details>;
}
