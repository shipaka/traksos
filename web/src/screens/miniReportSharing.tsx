import {useState,useEffect,useLayoutEffect,useRef} from 'react';
import {api,ApiError} from '../api.ts';
import {mergeMiniPage} from './miniJournalRecovery20261209.ts';
import {miniShareSize,miniJsonBytes,MINI_SHARE_MAX_BYTES,type MiniSharePayload} from './miniShareSize.ts';
import {MiniReportPagination} from './miniReportPagination.tsx';
import {miniShareInputRejected,retainMiniSharedSnapshot} from './miniShareRecovery20261211.ts';
import {miniFormatLabel,miniOutcomeLabel} from './miniReportLabels20261212.ts';
type Summary={observedAt:number,vehicle:string,maker:string,model:string,blockLabel:string,part:string,format:string,outcome:string,details:string[],faults?:{code:string,status:string,ecuOccurrence:number|null}[],source?:string};
type Item={id:string,order_id:string,shared_at:string,summary:Summary};
type Cursor={beforeAt:string,beforeId:string};
export function ShareMiniReport({id,payload,shared,hasFaults=false,suspended=false,onChanged}:{id:string,payload:MiniSharePayload,shared:boolean,hasFaults?:boolean,suspended?:boolean,onChanged:()=>Promise<void>}){
 const details=payload.details;
 const [open,setOpen]=useState(false),[selected,setSelected]=useState<number[]>([]),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[includeFaults,setIncludeFaults]=useState(false);
 const [pending,setPending]=useState<boolean|null>(null);const lock=useRef(false);
 useEffect(()=>{if(pending!==null&&!busy&&!suspended&&shared===pending){setPending(null);setOpen(false);setMsg('Состояние передачи подтверждено.');}},[shared,pending,suspended,busy]);
 async function run(target:boolean,fn:()=>Promise<void>){if(lock.current||suspended||pending!==null)return;lock.current=true;setBusy(true);setMsg('');let needsRead=true;try{await fn();setPending(target);}catch(e){if(e instanceof ApiError&&miniShareInputRejected(e.status)){needsRead=false;setPending(null);setMsg(target&&e.code==='mini_share_size'?'Сервер отклонил слишком большую сводку. Снимите отметки с длинных строк или исключите коды.':'Запрос отклонён. Исправьте ввод или закройте форму.');}else{setPending(target);setMsg('Результат передачи или отзыва не подтверждён. Повтор не отправляется автоматически.');}}finally{if(needsRead){try{await onChanged();}catch{setMsg('Не удалось сверить состояние передачи. Повторите чтение.');}}lock.current=false;setBusy(false);}}
 const blocked=busy||suspended||pending!==null;
 const bytes=miniJsonBytes;
 const summaryBytes=miniShareSize(payload,selected,hasFaults&&includeFaults);const tooLarge=summaryBytes!==null&&summaryBytes>MINI_SHARE_MAX_BYTES;
 return <div className="card">
   {shared?<><p>Сводка передана клиенту.</p><button disabled={blocked} onClick={()=>{if(confirm('Отозвать сводку из кабинета клиента?'))void run(false,async()=>{await api('DELETE','/api/me/mini-reports/'+id+'/share');});}}>Отозвать сводку</button></>:<button disabled={blocked} onClick={()=>{setOpen(!open);setSelected([]);setIncludeFaults(false);}}>Передать результат клиенту</button>}
   {open&&!shared&&<><p>Отметьте только строки, которые можно передать владельцу заявки. Название блока, артикул, марка, модель, время и статус также будут переданы. Координаты не передаются. Не выбирайте строки с личными данными.</p>
    {details.map((d,i)=><label key={i} style={{display:'block',overflowWrap:'anywhere'}}><input type="checkbox" checked={selected.includes(i)} disabled={blocked||(!selected.includes(i)&&selected.length>=100)} onChange={e=>setSelected(old=>e.target.checked?[...old,i]:old.filter(x=>x!==i))}/>{d} {selected.includes(i)&&<small> · {bytes(d)} байт</small>}</label>)}
    {hasFaults&&<label style={{display:'block'}}><input type="checkbox" checked={includeFaults} disabled={blocked} onChange={e=>setIncludeFaults(e.target.checked)}/>Передать структурированные коды, статусы и счётчики ЭБУ (без серийных номеров и идентификатора адаптера)</label>}
    <p>Выбрано строк: {selected.length} / 100 · размер всей сводки: {summaryBytes===null?'не удалось оценить':summaryBytes.toLocaleString('ru-RU')+' байт'} / 100 000 байт.</p><p className="note">Включены выбранные строки, технические сведения и отмеченные коды. Сервер повторно проверит размер и допустимость данных.</p>{tooLarge&&<p role="alert">Сводка слишком большая. Снимите отметки с длинных строк или исключите структурированные коды.</p>}{summaryBytes===null&&<p role="alert">Не удалось рассчитать размер выбранных данных. Исключите структурированные коды или перечитайте отчёт.</p>}<p className="note">Для передачи требуется хотя бы одна разрешённая текстовая строка. Структурированные коды можно добавить к выбранным строкам.</p>
    <button disabled={blocked||selected.length===0||tooLarge||summaryBytes===null} onClick={()=>{if(confirm('Передать отмеченные строки и техническую сводку владельцу заявки?'))void run(true,async()=>{await api('POST','/api/me/mini-reports/'+id+'/share',{indices:[...selected].sort((a,b)=>a-b),includeFaults:hasFaults&&includeFaults});setOpen(false);});}}>Подтвердить передачу</button>
    <button disabled={blocked} onClick={()=>setOpen(false)}>Отмена</button></>}
   {pending!==null&&<div role="alert"><button disabled={busy||suspended} onClick={()=>void onChanged().catch(()=>setMsg('Не удалось сверить состояние передачи.'))}>Повторить проверку состояния</button><button disabled={busy||suspended} onClick={()=>{if(confirm('Вы сверили состояние передачи?'))setPending(null);}}>Снять блокировку после сверки</button></div>}
   {msg&&<p role="status">{msg}</p>}
 </div>;
}
export function ReceivedMiniReports({vehicleId}:{vehicleId:string}){
 const [rows,setRows]=useState<Item[]>([]),[next,setNext]=useState<Cursor|null>(null),[busy,setBusy]=useState(true),[msg,setMsg]=useState('');
 const [failedCursor,setFailedCursor]=useState<Cursor|null>(null),[uncertainDelete,setUncertainDelete]=useState<string|null>(null);const seq=useRef(0);
 const [lastPage,setLastPage]=useState(false);
 const heading=useRef<HTMLHeadingElement>(null),[deleteNotice,setDeleteNotice]=useState('');const deleteLock=useRef(false),deleteOpener=useRef<HTMLButtonElement|null>(null);
 async function load(cursor?:Cursor){const n=++seq.current;setBusy(true);setMsg('');setFailedCursor(null);if(!cursor){setNext(null);setLastPage(false);}try{
   const p=new URLSearchParams();if(vehicleId)p.set(vehicleId.startsWith('trailer-')?'trailerId':'vehicleId',vehicleId.startsWith('trailer-')?vehicleId.slice(8):vehicleId);if(cursor){p.set('beforeAt',cursor.beforeAt);p.set('beforeId',cursor.beforeId);}
   const r=await api<{items:Item[],next:Cursor|null}>('GET','/api/me/mini-shared-reports?'+p);
   if(!r||!Array.isArray(r.items)||!r.items.every(x=>x&&typeof x.id==='string'&&x.summary&&Array.isArray(x.summary.details)&&x.summary.details.every(d=>typeof d==='string')&&(!x.summary.faults||Array.isArray(x.summary.faults)))||!(r.next===null||(r.next&&typeof r.next.beforeAt==='string'&&typeof r.next.beforeId==='string')))throw new Error('Invalid shared report page');
   if(n===seq.current){setRows(old=>mergeMiniPage(old,r.items,!!cursor));setNext(r.next);setLastPage(!!cursor&&!r.next);}
 }catch(error){if(n===seq.current){const retain=error instanceof ApiError&&retainMiniSharedSnapshot(error.status);if(!retain){setRows([]);setNext(null);setLastPage(false);}setFailedCursor(retain?cursor??null:null);setMsg('Не удалось загрузить полученные отчёты');}}finally{if(n===seq.current)setBusy(false);}}
 useEffect(()=>{void load();return()=>{seq.current++;};},[]);
 useLayoutEffect(()=>{
   if(busy||!deleteOpener.current)return;
   const opener=deleteOpener.current;
   deleteOpener.current=null;
   // The user may have moved to the garage picker while readback was pending.
   const active=document.activeElement;
   if(active===opener||active===document.body||!active?.isConnected)heading.current?.focus();
 },[busy]);
 async function removeReport(id:string,opener:HTMLButtonElement){
   if(deleteLock.current||busy||msg||!confirm('Удалить полученную сводку из кабинета?'))return;
   deleteLock.current=true;deleteOpener.current=opener;setBusy(true);setDeleteNotice('');
   try{
     await api('DELETE','/api/me/mini-shared-reports/'+id);
     setDeleteNotice('Удаление полученной сводки подтверждено сервером.');
   }catch(e){
     if(e instanceof ApiError&&e.status>=400&&e.status<500&&e.status!==409)setDeleteNotice('Удаление отклонено: '+e.message);
     else setUncertainDelete(id);
   }finally{await load();deleteLock.current=false;}
 }
 return <section aria-labelledby="mini-shared-history"><h2 id="mini-shared-history" ref={heading} tabIndex={-1}>Диагностики от мастеров</h2><button type="button" className="mini-history-action" disabled={busy||deleteLock.current} onClick={()=>{setDeleteNotice('');void load();}}>Обновить с первой страницы</button><p className="note">Обновление возвращает к первой странице полученных сводок.</p>{deleteNotice&&<p role="status">{deleteNotice}</p>}
  {busy&&!uncertainDelete&&<p role="status">Обновляем полученные сводки…</p>}
  {!busy&&!rows.length&&!msg&&<p>Переданных отчётов пока нет.</p>}
  {msg&&rows.length>0&&<p role="status">Последняя полученная копия. Актуальность и состояние передачи не подтверждены.</p>}
  {rows.map(r=><details key={r.id} className="card" style={{overflowWrap:"anywhere"}}><summary>{new Date(r.summary.observedAt).toLocaleString('ru-RU')} · {r.summary.blockLabel||'Неизвестный блок'}</summary>
    <p>{r.summary.maker} {r.summary.model} · {r.summary.part||'Артикул неизвестен'} · Формат: <span title={r.summary.format}>{miniFormatLabel(r.summary.format)}</span></p>
    <p>Результат офлайн-разбора: {miniOutcomeLabel(r.summary.outcome)} · передан {new Date(r.shared_at).toLocaleString('ru-RU')}</p>
    <a className="mini-history-action" href={'#/order/'+encodeURIComponent(r.order_id)}>Заявка</a>
    {r.summary.faults&&<div className="stack"><b>Неисправности по сохранённому наблюдению</b><small>Ручной импорт, не текущее состояние ЭБУ.</small>{r.summary.faults.length===0&&<p>В переданном наблюдении нет кодов. Это не проверка всей машины.</p>}{r.summary.faults.map((f,i)=><div key={i} className="card"><b>{f.code}</b><p>{f.status==='ACTIVE'?'Активная':f.status==='STORED'?'Сохранённая':'Статус неизвестен'} · Счётчик ЭБУ: {f.ecuOccurrence??'не передан'}</p></div>)}</div>}
    {r.summary.details.map((d,i)=><p key={i} style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{d}</p>)}
    <button type="button" className="mini-history-action mini-history-danger" disabled={busy||!!msg||!!uncertainDelete} onClick={e=>void removeReport(r.id,e.currentTarget)}>Удалить полученную сводку</button>
  </details>)}
  {msg&&<div role="alert">{msg}{!failedCursor&&<> <button disabled={busy} onClick={()=>void load()}>Повторить загрузку</button></>}</div>}
  {(next||failedCursor||lastPage)&&<MiniReportPagination busy={busy} done={lastPage}
    label="Ещё сводки мастеров" retryLabel="Повторить загрузку сводок мастеров" doneLabel="Все сводки мастеров загружены."
    retry={!!failedCursor} onLoad={()=>void load(failedCursor??next??undefined)}/>}
  {uncertainDelete&&<div role="alert">Результат удаления не подтверждён. {busy?'Проверяем обновлённый список…':msg?'Не удалось перечитать список. Повторите загрузку.':'Список перечитан. Отсутствие сводки на этой странице не доказывает удаление.'} <button disabled={busy||!!msg} onClick={()=>setUncertainDelete(null)}>Снять блокировку после сверки</button></div>}
 </section>;
}
