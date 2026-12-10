import { useRef, useState } from 'react';
import { api, ApiError } from '../api.ts';
import { researchGroupKey,researchHttps,researchDate } from './miniResearchQa20261210.ts';

type Group={edition:string,target:string|null,code:string,status:string};
type HistoryRow={action:string,revision:number,decision:Record<string,unknown>,created_at:string};
type Row={group_key:Group,reported_max:number,status:string,evidence:string,revision:number};
export function MiniDisplayResearch(){
  const [rows,setRows]=useState<Row[]>([]),[page,setPage]=useState(0),[more,setMore]=useState(false);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [edit,setEdit]=useState<Row|null>(null);
  const [baseline,setBaseline]=useState<Row|null>(null),[conflict,setConflict]=useState(false),[latest,setLatest]=useState<Row|null>(null),[stale,setStale]=useState(false);
  const running=useRef(false);
  const [proposal,setProposal]=useState<{row:Row,baseCommit:string,component:string,condition:string,sourceUrl:string,document:string,locator:string}|null>(null);
  const [history,setHistory]=useState<{group:Group,items:HistoryRow[],page:number,more:boolean}|null>(null);
  const key=(group:Group)=>researchGroupKey(group);
  const dirty=!!edit&&!!baseline&&(edit.status!==baseline.status||edit.evidence!==baseline.evidence);
  const proposalDirty=!!proposal&&[proposal.baseCommit,proposal.component,proposal.condition,proposal.sourceUrl,proposal.document,proposal.locator].some(v=>v.trim());
  const allowLeave=()=>!(dirty||proposalDirty)||window.confirm('Есть несохранённый черновик. Отказаться от изменений?');
  function closePanels(){setEdit(null);setBaseline(null);setProposal(null);setHistory(null);setConflict(false);setLatest(null);}
  function chooseEdit(row:Row){if(edit&&key(edit.group_key)===key(row.group_key))return;if(!allowLeave())return;closePanels();setEdit({...row});setBaseline(row);}
  function chooseProposal(row:Row){if(proposal&&key(proposal.row.group_key)===key(row.group_key))return;if(!allowLeave())return;closePanels();setProposal({row,baseCommit:'',component:'',condition:'',sourceUrl:'',document:'',locator:''});}
  async function loadHistory(group:Group,page:number){
    const data=await api<{items:HistoryRow[],more:boolean}>('POST','/api/admin/mini-display-research/history',{group,page});
    setHistory({group,page,...data});
  }
  async function load(p:number){
    const r=await api<{items:Row[],more:boolean}>('GET','/api/admin/mini-display-research/groups?page='+p);
    setRows(r.items);setPage(p);setMore(r.more);setStale(false);return r.items;
  }
  function clearOnDenied(e:unknown){if(e instanceof ApiError&&([401,403].includes(e.status)||e.code==='session_changed')){setRows([]);closePanels();}}
  async function run(fn:()=>Promise<void>){if(running.current)return;running.current=true;setBusy(true);setMessage('');try{await fn();}catch(e){clearOnDenied(e);setMessage('Операция не подтверждена: проверьте формат, права или обновите список.');}finally{running.current=false;setBusy(false);}}
  async function refresh(p:number,confirmed?:string){try{await load(p);if(confirmed)setMessage(confirmed);}catch(e){clearOnDenied(e);setStale(true);setMessage((confirmed?confirmed+'. ':'')+'Не удалось обновить список. Повторите только чтение.');}}
  function browse(p:number){if(!allowLeave())return;closePanels();void run(()=>refresh(p));}
  async function reconcile(row:Row){
    setConflict(true);setLatest(null);setStale(true);
    try{
      const items=await load(page);
      const fresh=items.find(r=>key(r.group_key)===key(row.group_key));
      await loadHistory(row.group_key,0);
      if(fresh){setLatest(fresh);setMessage('Получена актуальная ревизия. Сверьте её с черновиком перед новой записью.');}
      else{setMessage('Группа не найдена на этой странице. Черновик сохранён, повторная запись заблокирована.');}
    }catch(e){setLatest(null);setStale(true);clearOnDenied(e);setMessage('Не удалось сверить текущую ревизию. Черновик сохранён, повторная запись заблокирована.');}
  }
  return <section className="card"><h2>Отображаемые коды — отдельное исследование</h2>
    <p>Ручные справочные наблюдения, не электронные DTC. Максимум сохранений в загруженном снимке, не число автомобилей. DOCUMENTED не публикует расшифровку.</p>
    <label>Импорт JSON из локального журнала Mini <input type="file" accept=".json,application/json" disabled={busy} onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';if(!file)return;
      if(file.size>40000){setMessage('Файл слишком большой');return;}
      if(!allowLeave()||!confirm('Импортировать технические коды из этого файла?'))return;
      closePanels();void run(async()=>{const data=JSON.parse(await file.text());const r=await api<{accepted:number}>('POST','/api/admin/mini-display-research/import',data);await refresh(0,'Импорт подтверждён. Принято групп: '+r.accepted);});
    }}/></label>
    <button disabled={busy} onClick={()=>browse(0)}>Обновить</button>
    {stale&&<p role="status">Показана последняя подтверждённая выдача. Список устарел.</p>}
    {message&&<p role="status">{message}</p>}
    {rows.map(row=><div key={key(row.group_key)} className="card">
      <strong>{row.group_key.edition} · {row.group_key.code}</strong>
      <p>{row.group_key.target??'Семейство не указано'} · {row.group_key.status} · максимум: {row.reported_max} · {row.status}</p>
      {row.evidence&&<p>{row.evidence}</p>}
      <button disabled={busy||stale} onClick={()=>chooseEdit(row)}>Рассмотреть</button>
      <button disabled={busy} onClick={()=>{if((edit&&key(edit.group_key)!==key(row.group_key))||(proposal&&key(proposal.row.group_key)!==key(row.group_key))){if(!allowLeave())return;closePanels();}void run(()=>loadHistory(row.group_key,0));}}>История решений</button>
      {row.status==='DOCUMENTED'&&<button disabled={busy||stale} onClick={()=>chooseProposal(row)}>Подготовить дополнение</button>}
    </div>)}
    <button disabled={busy||page===0} onClick={()=>browse(page-1)}>Назад</button>
    <span> Страница {page+1} </span>
    <button disabled={busy||!more} onClick={()=>browse(page+1)}>Далее</button>
    {history&&<div className="card">
      <strong>История: {history.group.edition} · {history.group.code}</strong>
      {history.items.length===0&&<p>Записей аудита нет.</p>}
      {history.items.map((row,i)=><div key={i}>
        <p>{row.action==='REVIEW'?'Решение':'Выгрузка проекта'} · ревизия {row.revision} · {researchDate(row.created_at)}</p>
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
      {proposal.sourceUrl&&!researchHttps(proposal.sourceUrl)&&<p role="alert" className="note">Укажите HTTPS-ссылку на документ без логина и пароля.</p>}
      <button disabled={busy||stale||!researchHttps(proposal.sourceUrl)||!(/^[0-9a-f]{40}$/.test(proposal.baseCommit))||
        ![proposal.component,proposal.condition,proposal.sourceUrl,proposal.document,proposal.locator].every(v=>v.trim())}
        onClick={()=>void run(async()=>{
          const {row,...fields}=proposal;
          const data=await api<unknown>('POST','/api/admin/mini-display-research/proposal',{group:row.group_key,revision:row.revision,...fields});
          const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
          const link=document.createElement('a');link.href=url;link.download='traksos-display-proposal.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
          setProposal(null);setMessage('Проект выгружен; публикации нет.');
        })}>Выгрузить проект JSON</button>
      <button disabled={busy} onClick={()=>{if(allowLeave())setProposal(null);}}>Отмена</button>
    </div>}
    {edit&&<div className="card"><strong>Решение: {edit.group_key.edition} · {edit.group_key.code} · ревизия {edit.revision}</strong>
      <label>Статус <select value={edit.status} disabled={busy} onChange={e=>setEdit({...edit,status:e.target.value})}>
        {['NEW','IN_REVIEW','DOCUMENTED','REJECTED'].map(s=><option key={s}>{s}</option>)}
      </select></label>
      <label>Источник / причина <input maxLength={800} value={edit.evidence} disabled={busy} onChange={e=>setEdit({...edit,evidence:e.target.value})}/></label>
      {conflict&&<div role="status" className="card"><b>Старая ревизия заблокирована</b><p>Черновик сохранён. Перед новой записью сверяйте актуальное решение.</p>
        <button disabled={busy} onClick={()=>void run(()=>reconcile(edit))}>Сверить ревизию</button>
        {latest&&<><p>На сервере: ревизия {latest.revision} · {latest.status}</p><p>{latest.evidence||'Без комментария'}</p><button disabled={busy} onClick={()=>{if(!confirm('Применить актуальную ревизию и сохранить свой черновик для нового решения?'))return;setBaseline(latest);setEdit({...edit,revision:latest.revision,reported_max:latest.reported_max});setConflict(false);setLatest(null);}}>Использовать актуальную ревизию</button></>}
      </div>}
      <button disabled={busy||conflict||stale||(['DOCUMENTED','REJECTED'].includes(edit.status)&&!edit.evidence.trim())} onClick={()=>void run(async()=>{
        try{await api('POST','/api/admin/mini-display-research/review',{group:edit.group_key,revision:edit.revision,status:edit.status,evidence:edit.evidence});}
        catch(e){if(e instanceof ApiError&&(e.status===409||e.status===0||e.status>=500)){await reconcile(edit);return;}throw e;}
        closePanels();await refresh(page,'Решение сохранено');
      })}>Сохранить решение</button><button disabled={busy} onClick={()=>{if(allowLeave())closePanels();}}>Отмена</button>
    </div>}
  </section>;
}
