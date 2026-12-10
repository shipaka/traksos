import {useState,useEffect,useRef} from 'react';
import {api} from '../api.ts';
import {mergeMiniPage,miniOutcomeLabel,miniPageBudget} from './miniJournalRecovery20261209.ts';
type Summary={observedAt:number,vehicle:string,maker:string,model:string,blockLabel:string,part:string,format:string,outcome:string,details:string[],faults?:{code:string,status:string,ecuOccurrence:number|null}[],source?:string};
type Item={id:string,order_id:string,shared_at:string,summary:Summary};
type Cursor={beforeAt:string,beforeId:string};
export function ShareMiniReport({id,details,shared,hasFaults=false,suspended=false,onChanged}:{id:string,details:string[],shared:boolean,hasFaults?:boolean,suspended?:boolean,onChanged:()=>Promise<void>}){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState<number[]>([]),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[includeFaults,setIncludeFaults]=useState(false);
 const [pending,setPending]=useState<boolean|null>(null);const lock=useRef(false);
 useEffect(()=>{if(pending!==null&&!busy&&!suspended&&shared===pending){setPending(null);setOpen(false);setMsg('Состояние передачи подтверждено.');}},[shared,pending,suspended,busy]);
 async function run(target:boolean,fn:()=>Promise<void>){if(lock.current||suspended||pending!==null)return;lock.current=true;setBusy(true);setMsg('');try{await fn();setPending(target);}catch{setPending(target);setMsg('Результат передачи или отзыва не подтверждён. Повтор не отправляется автоматически.');}finally{try{await onChanged();}catch{setMsg('Не удалось сверить состояние передачи. Повторите чтение.');}lock.current=false;setBusy(false);}}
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
export function ReceivedMiniReports({vehicleId,targetId}:{vehicleId:string,targetId?:string}){
 const [rows,setRows]=useState<Item[]>([]),[next,setNext]=useState<Cursor|null>(null),[busy,setBusy]=useState(true),[msg,setMsg]=useState('');
 const [failedCursor,setFailedCursor]=useState<Cursor|null>(null),[uncertainDelete,setUncertainDelete]=useState<string|null>(null);const seq=useRef(0);
 const [expanded,setExpanded]=useState<Set<string>>(()=>new Set()),[focusId,setFocusId]=useState(''),[pageNotice,setPageNotice]=useState(''),[loaded,setLoaded]=useState(false);
 const focusedTarget=useRef(''),pages=useRef(0);
 async function load(cursor?:Cursor){const n=++seq.current;setBusy(true);setMsg('');setFailedCursor(null);try{
   let incoming:Item[]=[],position=cursor??null,count=0;
   const budget=cursor?1:miniPageBudget(pages.current,!!targetId),visited=new Set<string>();
   do{
     const p=new URLSearchParams();if(vehicleId)p.set(vehicleId.startsWith('trailer-')?'trailerId':'vehicleId',vehicleId.startsWith('trailer-')?vehicleId.slice(8):vehicleId);if(position){p.set('beforeAt',position.beforeAt);p.set('beforeId',position.beforeId);}
     const r=await api<{items:Item[],next:Cursor|null}>('GET','/api/me/mini-shared-reports?'+p);
     if(n!==seq.current)return;
     if(!r||!Array.isArray(r.items))throw Error('Invalid shared history');
     incoming=mergeMiniPage(incoming,r.items,true);count++;position=r.next;
     if(position){const key=position.beforeAt+'|'+position.beforeId;if(visited.has(key))throw Error('Repeated cursor');visited.add(key);}
     if(targetId&&incoming.some(row=>row.id===targetId)&&count>=pages.current)break;
   }while(position&&count<budget);
   if(n===seq.current){const known=new Set(cursor?rows.map(row=>row.id):[]),fresh=incoming.filter(row=>!known.has(row.id));setRows(old=>mergeMiniPage(old,incoming,!!cursor));setNext(position);setLoaded(true);pages.current=cursor?pages.current+count:count;
     if(targetId&&incoming.some(row=>row.id===targetId)&&focusedTarget.current!==targetId){focusedTarget.current=targetId;setExpanded(old=>new Set([...old,targetId]));setFocusId(targetId);}
     else if(cursor&&fresh.length)setFocusId(fresh[0].id);if(cursor)setPageNotice('Добавлено сводок: '+fresh.length);
   }
 }catch{if(n===seq.current){setFailedCursor(cursor??null);setMsg('Не удалось загрузить полученные отчёты');}}finally{if(n===seq.current)setBusy(false);}}
 useEffect(()=>{void load();return()=>{seq.current++;};},[]);
 useEffect(()=>{if(!focusId||busy)return;const node=document.getElementById('mini-received-'+focusId)?.querySelector('summary');if(node instanceof HTMLElement){node.focus();node.scrollIntoView({block:'nearest'});}setFocusId('');},[focusId,busy,rows]);
 return <section><h2>Диагностики от мастеров</h2><button disabled={busy} onClick={()=>void load()}>Обновить</button>
  {!busy&&!rows.length&&!msg&&<p>Переданных отчётов пока нет.</p>}
  {busy&&<p role="status">Загружаем полученные сводки…</p>}
  {pageNotice&&<p role="status">{pageNotice}</p>}
  {targetId&&loaded&&!rows.some(r=>r.id===targetId)&&!busy&&!msg&&<p role="status">{next?'Выбранная сводка ещё не найдена. Продолжите поиск кнопкой «Показать ещё».':'Выбранная сводка не найдена в этой истории.'}</p>}
  {rows.map(r=><details key={r.id} id={'mini-received-'+r.id} className="card" open={expanded.has(r.id)} onToggle={e=>{const open=e.currentTarget.open;setExpanded(old=>{if(old.has(r.id)===open)return old;const updated=new Set(old);if(open)updated.add(r.id);else updated.delete(r.id);return updated;});}}><summary style={{overflowWrap:'anywhere',minWidth:0}}>{new Date(r.summary.observedAt).toLocaleString('ru-RU')} · {r.summary.blockLabel||'Неизвестный блок'} · {[r.summary.maker,r.summary.model].filter(Boolean).join(' ')||'Техника не указана'}</summary>
    <p>{r.summary.maker} {r.summary.model} · {r.summary.part||'Артикул неизвестен'} · {r.summary.format}</p>
    <p>Результат офлайн-разбора: {miniOutcomeLabel(r.summary.outcome)} ({r.summary.outcome}) · передан {new Date(r.shared_at).toLocaleString('ru-RU')}</p>
    <a href={'#/order/'+encodeURIComponent(r.order_id)}>Заявка</a>
    {r.summary.faults&&<div className="stack"><b>Неисправности по сохранённому наблюдению</b><small>Ручной импорт, не текущее состояние ЭБУ.</small>{r.summary.faults.length===0&&<p>В переданном наблюдении нет кодов. Это не проверка всей машины.</p>}{r.summary.faults.map((f,i)=><div key={i} className="card"><b>{f.code}</b><p>{f.status==='ACTIVE'?'Активная':f.status==='STORED'?'Сохранённая':'Статус неизвестен'} · Счётчик ЭБУ: {f.ecuOccurrence??'не передан'}</p></div>)}</div>}
    {r.summary.details.map((d,i)=><p key={i} style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{d}</p>)}
    <button disabled={busy||!!msg||!!uncertainDelete} onClick={async()=>{if(!confirm('Удалить полученную сводку из кабинета?'))return;setBusy(true);try{await api('DELETE','/api/me/mini-shared-reports/'+r.id);}catch{setUncertainDelete(r.id);}finally{await load();}}}>Удалить полученную сводку</button>
  </details>)}
  {next&&!msg&&<button disabled={busy} onClick={()=>void load(next)}>Показать ещё</button>}{msg&&<div role="alert">{msg}{rows.length>0&&<p>Показаны последние полученные данные; актуальность не подтверждена.</p>} <button disabled={busy} onClick={()=>void load(failedCursor??undefined)}>Повторить загрузку</button></div>}
  {uncertainDelete&&<div role="alert">Результат удаления не подтверждён. Список перечитан; отсутствие записи на странице не доказывает удаление. <button disabled={busy||!!msg} onClick={()=>setUncertainDelete(null)}>Снять блокировку после сверки</button></div>}
 </section>;
}
