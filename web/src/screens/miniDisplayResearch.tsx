import { useState } from 'react';
import { api } from '../api.ts';

type Group={edition:string,target:string|null,code:string,status:string};
type HistoryRow={action:string,revision:number,decision:Record<string,unknown>,created_at:string};
type Row={group_key:Group,reported_max:number,status:string,evidence:string,revision:number};
export function MiniDisplayResearch(){
  const [rows,setRows]=useState<Row[]>([]),[page,setPage]=useState(0),[more,setMore]=useState(false);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [edit,setEdit]=useState<Row|null>(null);
  const [proposal,setProposal]=useState<{row:Row,baseCommit:string,component:string,condition:string,sourceUrl:string,document:string,locator:string}|null>(null);
  const [history,setHistory]=useState<{group:Group,items:HistoryRow[],page:number,more:boolean}|null>(null);
  async function loadHistory(group:Group,page:number){
    const data=await api<{items:HistoryRow[],more:boolean}>('POST','/api/admin/mini-display-research/history',{group,page});
    setHistory({group,page,...data});
  }
  async function load(p:number){
    const r=await api<{items:Row[],more:boolean}>('GET','/api/admin/mini-display-research/groups?page='+p);
    setRows(r.items);setPage(p);setMore(r.more);
  }
  async function run(fn:()=>Promise<void>){setBusy(true);setMessage('');try{await fn();}catch{setMessage('Операция не выполнена: проверьте формат, права или обновите список.');}finally{setBusy(false);}}
  return <section className="card"><h2>Отображаемые коды — отдельное исследование</h2>
    <p>Ручные справочные наблюдения, не электронные DTC. Максимум сохранений в загруженном снимке, не число автомобилей. DOCUMENTED не публикует расшифровку.</p>
    <label>Импорт JSON из локального журнала Mini <input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';if(!file)return;
      if(file.size>40000){setMessage('Файл слишком большой');return;}
      if(!confirm('Импортировать технические коды из этого файла?'))return;
      void run(async()=>{const data=JSON.parse(await file.text());const r=await api<{accepted:number}>('POST','/api/admin/mini-display-research/import',data);await load(0);setMessage('Принято групп: '+r.accepted);});
    }}/></label>
    <button disabled={busy} onClick={()=>void run(()=>load(0))}>Обновить</button>
    {message&&<p>{message}</p>}
    {rows.map(row=><div key={JSON.stringify(row.group_key)} className="card">
      <strong>{row.group_key.edition} · {row.group_key.code}</strong>
      <p>{row.group_key.target??'Семейство не указано'} · {row.group_key.status} · максимум: {row.reported_max} · {row.status}</p>
      {row.evidence&&<p>{row.evidence}</p>}
      <button disabled={busy} onClick={()=>setEdit({...row})}>Рассмотреть</button>
      <button disabled={busy} onClick={()=>void run(()=>loadHistory(row.group_key,0))}>История решений</button>
      {row.status==='DOCUMENTED'&&<button disabled={busy} onClick={()=>setProposal({row,baseCommit:'',component:'',condition:'',sourceUrl:'',document:'',locator:''})}>Подготовить дополнение</button>}
    </div>)}
    <button disabled={busy||page===0} onClick={()=>void run(()=>load(page-1))}>Назад</button>
    <span> Страница {page+1} </span>
    <button disabled={busy||!more} onClick={()=>void run(()=>load(page+1))}>Далее</button>
    {history&&<div className="card">
      <strong>История: {history.group.edition} · {history.group.code}</strong>
      {history.items.length===0&&<p>Записей аудита нет.</p>}
      {history.items.map((row,i)=><div key={i}>
        <p>{row.action==='REVIEW'?'Решение':'Выгрузка проекта'} · ревизия {row.revision} · {row.created_at}</p>
        <p>{typeof row.decision.status==='string'?row.decision.status:''} {typeof row.decision.evidence==='string'?row.decision.evidence:''}</p>
        {typeof row.decision.baseCommit==='string'&&<p>База: {row.decision.baseCommit}</p>}
      </div>)}
      <button disabled={busy||history.page===0} onClick={()=>void run(()=>loadHistory(history.group,history.page-1))}>Назад</button>
      <button disabled={busy||!history.more} onClick={()=>void run(()=>loadHistory(history.group,history.page+1))}>Далее</button>
      <button disabled={busy} onClick={()=>setHistory(null)}>Закрыть историю</button>
    </div>}
    {proposal&&<div className="card">
      <strong>Предложение: {proposal.row.group_key.edition} · {proposal.row.group_key.code}</strong>
      <p>Только проект для проверки в репозитории. Не изменяет справочник или приложение.</p>
      {([['baseCommit','SHA текущей базы (40 символов)',40],['component','Компонент',160],
        ['condition','Описание неисправности',500],['sourceUrl','HTTPS-ссылка на документ',800],
        ['document','Название и редакция документа',160],['locator','Страница / таблица / пункт',120]] as const).map(([field,label,max])=>
        <label key={field}>{label} <input maxLength={max} value={proposal[field]} disabled={busy} onChange={e=>setProposal({...proposal,[field]:e.target.value})}/></label>)}
      <button disabled={busy||!(/^[0-9a-f]{40}$/.test(proposal.baseCommit))||
        ![proposal.component,proposal.condition,proposal.sourceUrl,proposal.document,proposal.locator].every(v=>v.trim())}
        onClick={()=>void run(async()=>{
          const {row,...fields}=proposal;
          const data=await api<unknown>('POST','/api/admin/mini-display-research/proposal',{group:row.group_key,revision:row.revision,...fields});
          const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
          const link=document.createElement('a');link.href=url;link.download='traksos-display-proposal.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
          setProposal(null);setMessage('Проект выгружен; публикации нет.');
        })}>Выгрузить проект JSON</button>
      <button disabled={busy} onClick={()=>setProposal(null)}>Отмена</button>
    </div>}
    {edit&&<div className="card"><strong>{edit.group_key.edition} · {edit.group_key.code}</strong>
      <label>Статус <select value={edit.status} disabled={busy} onChange={e=>setEdit({...edit,status:e.target.value})}>
        {['NEW','IN_REVIEW','DOCUMENTED','REJECTED'].map(s=><option key={s}>{s}</option>)}
      </select></label>
      <label>Источник / причина <input maxLength={800} value={edit.evidence} disabled={busy} onChange={e=>setEdit({...edit,evidence:e.target.value})}/></label>
      <button disabled={busy||(['DOCUMENTED','REJECTED'].includes(edit.status)&&!edit.evidence.trim())} onClick={()=>void run(async()=>{
        await api('POST','/api/admin/mini-display-research/review',{group:edit.group_key,revision:edit.revision,status:edit.status,evidence:edit.evidence});
        setEdit(null);await load(page);
      })}>Сохранить решение</button><button disabled={busy} onClick={()=>setEdit(null)}>Отмена</button>
    </div>}
  </section>;
}
