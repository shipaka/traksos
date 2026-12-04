import {useState,useEffect} from 'react';
import {api} from '../api.ts';
type Summary={observedAt:number,vehicle:string,maker:string,model:string,blockLabel:string,part:string,format:string,outcome:string,details:string[],faults?:{code:string,status:string,ecuOccurrence:number|null}[],source?:string};
type Item={id:string,order_id:string,shared_at:string,summary:Summary};
type Cursor={beforeAt:string,beforeId:string};
export function ShareMiniReport({id,details,shared,hasFaults=false,onChanged}:{id:string,details:string[],shared:boolean,hasFaults?:boolean,onChanged:()=>Promise<void>}){
 const [open,setOpen]=useState(false),[selected,setSelected]=useState<number[]>([]),[busy,setBusy]=useState(false),[msg,setMsg]=useState(''),[includeFaults,setIncludeFaults]=useState(false);
 async function run(fn:()=>Promise<void>){setBusy(true);setMsg('');try{await fn();}catch{setMsg('Передача не выполнена. Проверьте назначение заявки.');}finally{setBusy(false);}}
 return <div className="card">
   {shared?<><p>Сводка передана клиенту.</p><button disabled={busy} onClick={()=>{if(confirm('Отозвать сводку из кабинета клиента?'))void run(async()=>{await api('DELETE','/api/me/mini-reports/'+id+'/share');await onChanged();});}}>Отозвать сводку</button></>:<button disabled={busy} onClick={()=>{setOpen(!open);setSelected([]);setIncludeFaults(false);}}>Передать результат клиенту</button>}
   {open&&!shared&&<><p>Отметьте только строки, которые можно передать владельцу заявки. Название блока, артикул, марка, модель, время и статус также будут переданы. Координаты не передаются. Не выбирайте строки с личными данными.</p>
    {details.map((d,i)=><label key={i} style={{display:'block',overflowWrap:'anywhere'}}><input type="checkbox" checked={selected.includes(i)} disabled={busy||(!selected.includes(i)&&selected.length>=100)} onChange={e=>setSelected(old=>e.target.checked?[...old,i]:old.filter(x=>x!==i))}/>{d}</label>)}
    {hasFaults&&<label style={{display:'block'}}><input type="checkbox" checked={includeFaults} disabled={busy} onChange={e=>setIncludeFaults(e.target.checked)}/>Передать структурированные коды, статусы и счётчики ЭБУ (без серийных номеров и идентификатора адаптера)</label>}
    <p>Выбрано строк: {selected.length} / 100</p>
    <button disabled={busy||selected.length===0} onClick={()=>{if(confirm('Передать отмеченные строки и техническую сводку владельцу заявки?'))void run(async()=>{await api('POST','/api/me/mini-reports/'+id+'/share',{indices:[...selected].sort((a,b)=>a-b),includeFaults:hasFaults&&includeFaults});setOpen(false);await onChanged();});}}>Подтвердить передачу</button>
    <button disabled={busy} onClick={()=>setOpen(false)}>Отмена</button></>}
   {msg&&<p>{msg}</p>}
 </div>;
}
export function ReceivedMiniReports({vehicleId}:{vehicleId:string}){
 const [rows,setRows]=useState<Item[]>([]),[next,setNext]=useState<Cursor|null>(null),[busy,setBusy]=useState(false),[msg,setMsg]=useState('');
 async function load(cursor?:Cursor){setBusy(true);setMsg('');try{
   const p=new URLSearchParams();if(vehicleId)p.set(vehicleId.startsWith('trailer-')?'trailerId':'vehicleId',vehicleId.startsWith('trailer-')?vehicleId.slice(8):vehicleId);if(cursor){p.set('beforeAt',cursor.beforeAt);p.set('beforeId',cursor.beforeId);}
   const r=await api<{items:Item[],next:Cursor|null}>('GET','/api/me/mini-shared-reports?'+p);
   setRows(old=>cursor?[...old,...r.items.filter(x=>!old.some(y=>y.id===x.id))]:r.items);setNext(r.next);
 }catch{setRows([]);setNext(null);setMsg('Не удалось загрузить полученные отчёты');}finally{setBusy(false);}}
 useEffect(()=>{void load();},[]);
 return <section><h2>Диагностики от мастеров</h2><button disabled={busy} onClick={()=>void load()}>Обновить</button>
  {!busy&&!rows.length&&!msg&&<p>Переданных отчётов пока нет.</p>}
  {rows.map(r=><details key={r.id} className="card"><summary>{new Date(r.summary.observedAt).toLocaleString('ru-RU')} · {r.summary.blockLabel||'Неизвестный блок'}</summary>
    <p>{r.summary.maker} {r.summary.model} · {r.summary.part||'Артикул неизвестен'} · {r.summary.format}</p>
    <p>Результат офлайн-разбора: {r.summary.outcome} · передан {new Date(r.shared_at).toLocaleString('ru-RU')}</p>
    <a href={'#/order/'+encodeURIComponent(r.order_id)}>Заявка</a>
    {r.summary.faults&&<div className="stack"><b>Неисправности по сохранённому наблюдению</b><small>Ручной импорт, не текущее состояние ЭБУ.</small>{r.summary.faults.length===0&&<p>В переданном наблюдении нет кодов. Это не проверка всей машины.</p>}{r.summary.faults.map((f,i)=><div key={i} className="card"><b>{f.code}</b><p>{f.status==='ACTIVE'?'Активная':f.status==='STORED'?'Сохранённая':'Статус неизвестен'} · Счётчик ЭБУ: {f.ecuOccurrence??'не передан'}</p></div>)}</div>}
    {r.summary.details.map((d,i)=><p key={i} style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{d}</p>)}
    <button disabled={busy} onClick={async()=>{if(!confirm('Удалить полученную сводку из кабинета?'))return;setBusy(true);try{await api('DELETE','/api/me/mini-shared-reports/'+r.id);await load();}catch{setMsg('Не удалось удалить');}finally{setBusy(false);}}}>Удалить полученную сводку</button>
  </details>)}
  {next&&<button disabled={busy} onClick={()=>void load(next)}>Показать ещё</button>}{msg&&<p>{msg}</p>}
 </section>;
}
