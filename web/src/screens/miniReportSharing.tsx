import {useState,useEffect,useRef} from 'react';
import {api,ApiError} from '../api.ts';
import {mergeMiniPage} from './miniJournalRecovery20261209.ts';
type Summary={observedAt:number,vehicle:string,maker:string,model:string,blockLabel:string,part:string,format:string,outcome:string,details:string[],faults?:{code:string,status:string,ecuOccurrence:number|null}[],source?:string};
type Item={id:string,order_id:string,shared_at:string,summary:Summary};
type Cursor={beforeAt:string,beforeId:string};
export function ShareMiniReport({id,details,shared,hasFaults=false,suspended=false,onChanged}:{id:string,details:string[],shared:boolean,hasFaults?:boolean,suspended?:boolean,onChanged:()=>Promise<void>}){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState<number[]>([]),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[includeFaults,setIncludeFaults]=useState(false);
 const [pending,setPending]=useState<boolean|null>(null);const lock=useRef(false);
 useEffect(()=>{if(pending!==null&&!busy&&!suspended&&shared===pending){setPending(null);setOpen(false);setMsg('Состояние передачи подтверждено.');}},[shared,pending,suspended,busy]);
 async function run(target:boolean,fn:()=>Promise<void>){if(lock.current||suspended||pending!==null)return;lock.current=true;setBusy(true);setMsg('');try{await fn();setPending(target);}catch(e){if(e instanceof ApiError&&[400,422].includes(e.status)){setPending(null);setMsg('Запрос отклонён. Исправьте ввод или закройте форму.');}else{setPending(target);setMsg('Результат передачи или отзыва не подтверждён. Повтор не отправляется автоматически.');}}finally{try{await onChanged();}catch{setMsg('Не удалось сверить состояние передачи. Повторите чтение.');}lock.current=false;setBusy(false);}}
 const blocked=busy||suspended||pending!==null;
 return <div className="card">
   {shared?<><p>Сводка передана клиенту.</p><button disabled={blocked} onClick={()=>{if(confirm('Отозвать сводку из кабинета клиента?'))void run(false,async()=>{await api('DELETE','/api/me/mini-reports/'+id+'/share');});}}>Отозвать сводку</button></>:<button disabled={blocked} onClick={()=>{setOpen(!open);setSelected([]);setIncludeFaults(false);}}>Передать результат клиенту</button>}
   {open&&!shared&&<><p>Отметьте только строки, которые можно передать владельцу заявки. Название блока, артикул, марка, модель, время и статус также будут переданы. Координаты не передаются. Не выбирайте строки с личными данными.</p>
    {details.map((d,i)=><label key={i} style={{display:'block',overflowWrap:'anywhere'}}><input type="checkbox" checked={selected.includes(i)} disabled={blocked||(!selected.includes(i)&&selected.length>=100)} onChange={e=>setSelected(old=>e.target.checked?[...old,i]:old.filter(x=>x!==i))}/>{d}</label>)}
    {hasFaults&&<label style={{display:'block'}}><input type="checkbox" checked={includeFaults} disabled={blocked} onChange={e=>setIncludeFaults(e.target.checked)}/>Передать структурированные коды, статусы и счётчики ЭБУ (без серийных номеров и идентификатора адаптера)</label>}
    <p>Выбрано строк: {selected.length} / 100</p><p className="note">Для передачи требуется хотя бы одна разрешённая текстовая строка. Структурированные коды можно добавить к выбранным строкам.</p>
    <button disabled={blocked||selected.length===0} onClick={()=>{if(confirm('Передать отмеченные строки и техническую сводку владельцу заявки?'))void run(true,async()=>{await api('POST','/api/me/mini-reports/'+id+'/share',{indices:[...selected].sort((a,b)=>a-b),includeFaults:hasFaults&&includeFaults});setOpen(false);});}}>Подтвердить передачу</button>
    <button disabled={blocked} onClick={()=>setOpen(false)}>Отмена</button></>}
   {pending!==null&&<div role="alert"><button disabled={busy||suspended} onClick={()=>void onChanged().catch(()=>setMsg('Не удалось сверить состояние передачи.'))}>Повторить проверку состояния</button><button disabled={busy||suspended} onClick={()=>{if(confirm('Вы сверили состояние передачи?'))setPending(null);}}>Снять блокировку после сверки</button></div>}
   {msg&&<p role="status">{msg}</p>}
 </div>;
}
export function ReceivedMiniReports({vehicleId}:{vehicleId:string}){
 const [rows,setRows]=useState<Item[]>([]),[next,setNext]=useState<Cursor|null>(null),[busy,setBusy]=useState(true),[msg,setMsg]=useState('');
 const [failedCursor,setFailedCursor]=useState<Cursor|null>(null),[uncertainDelete,setUncertainDelete]=useState<string|null>(null);const seq=useRef(0);
 async function load(cursor?:Cursor){const n=++seq.current;setBusy(true);setMsg('');setFailedCursor(null);try{
   const p=new URLSearchParams();if(vehicleId)p.set(vehicleId.startsWith('trailer-')?'trailerId':'vehicleId',vehicleId.startsWith('trailer-')?vehicleId.slice(8):vehicleId);if(cursor){p.set('beforeAt',cursor.beforeAt);p.set('beforeId',cursor.beforeId);}
   const r=await api<{items:Item[],next:Cursor|null}>('GET','/api/me/mini-shared-reports?'+p);
   if(n===seq.current){setRows(old=>mergeMiniPage(old,r.items,!!cursor));setNext(r.next);}
 }catch(e){if(n===seq.current){if(e instanceof ApiError&&[401,403,404].includes(e.status)){setRows([]);setNext(null);}setFailedCursor(cursor??null);setMsg('Не удалось загрузить полученные отчёты');}}finally{if(n===seq.current)setBusy(false);}}
 useEffect(()=>{void load();return()=>{seq.current++;};},[]);
 return <section><h2>Диагностики от мастеров</h2><button disabled={busy} onClick={()=>void load()}>Обновить</button>
  {!busy&&!rows.length&&!msg&&<p>Переданных отчётов пока нет.</p>}
  {msg&&rows.length>0&&<p role="status">Последняя полученная копия. Актуальность и состояние передачи не подтверждены.</p>}
  {rows.map(r=><details key={r.id} className="card"><summary>{new Date(r.summary.observedAt).toLocaleString('ru-RU')} · {r.summary.blockLabel||'Неизвестный блок'}</summary>
    <p>{r.summary.maker} {r.summary.model} · {r.summary.part||'Артикул неизвестен'} · {r.summary.format}</p>
    <p>Результат офлайн-разбора: {r.summary.outcome} · передан {new Date(r.shared_at).toLocaleString('ru-RU')}</p>
    <a href={'#/order/'+encodeURIComponent(r.order_id)}>Заявка</a>
    {r.summary.faults&&<div className="stack"><b>Неисправности по сохранённому наблюдению</b><small>Ручной импорт, не текущее состояние ЭБУ.</small>{r.summary.faults.length===0&&<p>В переданном наблюдении нет кодов. Это не проверка всей машины.</p>}{r.summary.faults.map((f,i)=><div key={i} className="card"><b>{f.code}</b><p>{f.status==='ACTIVE'?'Активная':f.status==='STORED'?'Сохранённая':'Статус неизвестен'} · Счётчик ЭБУ: {f.ecuOccurrence??'не передан'}</p></div>)}</div>}
    {r.summary.details.map((d,i)=><p key={i} style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{d}</p>)}
    <button disabled={busy||!!msg||!!uncertainDelete} onClick={async()=>{if(!confirm('Удалить полученную сводку из кабинета?'))return;setBusy(true);try{await api('DELETE','/api/me/mini-shared-reports/'+r.id);}catch{setUncertainDelete(r.id);}finally{await load();}}}>Удалить полученную сводку</button>
  </details>)}
  {next&&!msg&&<button disabled={busy} onClick={()=>void load(next)}>Показать ещё</button>}{msg&&<div role="alert">{msg} <button disabled={busy} onClick={()=>void load(failedCursor??undefined)}>Повторить загрузку</button></div>}
  {uncertainDelete&&<div role="alert">Результат удаления не подтверждён. Список перечитан; отсутствие записи на странице не доказывает удаление. <button disabled={busy||!!msg} onClick={()=>setUncertainDelete(null)}>Снять блокировку после сверки</button></div>}
 </section>;
}
