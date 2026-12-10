import { useState,useRef,useEffect } from 'react';
import { api,getSessionEpoch } from '../api.ts';
import { miniAdminMsk,validResearchKeyPage,type ResearchKeyPage } from './miniAdminRecovery20261210.ts';
import { MiniResearchGroups } from './miniResearchGroups.tsx';
import { MiniDisplayResearch } from './miniDisplayResearch.tsx';
import { MiniRepairCatalogReview } from './miniRepairCatalogReview.tsx';

export function MiniResearchAdmin(){
  const [message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  async function run(fn:()=>Promise<void>){setBusy(true);setMessage('');try{await fn();}catch{setMessage('Не удалось выполнить выгрузку');}finally{setBusy(false);}}
  return <main><h1>Mini Diagnostic — исследования</h1><p>Непроверенные случаи для пополнения базы. Не подтверждают совместимость ЭБУ.</p>
    <ResearchKeys key={getSessionEpoch()}/>
    <button disabled={busy} onClick={()=>void run(async()=>{
      const items:any[]=[];let after:string|null=null;
      for(let page=0;page<200;page++){
        const result:{items:any[],next:string|null}=await api('GET','/api/admin/mini-research/export'+(after?'?after='+encodeURIComponent(after):''));
        items.push(...result.items);
        if(!result.next){
          const url=URL.createObjectURL(new Blob([JSON.stringify({schema:1,exportedAt:new Date().toISOString(),items},null,2)],{type:'application/json'}));
          const link=document.createElement('a');link.href=url;link.download='traksos-mini-research.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
          setMessage('Выгружено событий: '+items.length);return;
        }
        if(after===result.next)throw Error('cursor');after=result.next;
      }
      setMessage('Лимит выгрузки превышен; нужен серверный архив, неполный файл не создан.');
    })}>Скачать JSON для анализа</button>{message&&<p>{message}</p>}
    <MiniResearchGroups />
    <MiniDisplayResearch />
    <MiniRepairCatalogReview />
    <p>Проверенные расшифровки вносятся в исходный каталог отдельно, затем выпускается подписанный APK. Метаданные опубликованной версии задаются на сервере после подтверждения публикации в RuStore.</p><a href="#/admin">Назад</a></main>;
}

function ResearchKeys(){
  const [open,setOpen]=useState(false),[status,setStatus]=useState<'active'|'revoked'>('active'),[page,setPage]=useState(1);
  const [data,setData]=useState<ResearchKeyPage|null>(null),[readError,setReadError]=useState(false),[loading,setLoading]=useState(false);
  const [token,setToken]=useState(''),[receipt,setReceipt]=useState(''),[unknown,setUnknown]=useState(false),[needsRead,setNeedsRead]=useState(false),[writing,setWriting]=useState(false);
  const epoch=useRef(getSessionEpoch()).current,alive=useRef(true),seq=useRef(0),lock=useRef(false);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;seq.current++;};},[]);
  const current=()=>alive.current&&getSessionEpoch()===epoch;
  async function refresh(nextStatus=status,nextPage=page){
    const n=++seq.current;
    setOpen(true);setStatus(nextStatus);setPage(nextPage);setLoading(true);setReadError(false);setData(null);
    try{
      const r=await api('GET','/api/admin/mini-research/keys/page?status='+nextStatus+'&page='+nextPage);
      if(!validResearchKeyPage(r,nextStatus,nextPage))throw Error('response');
      if(current()&&seq.current===n){setData(r);if(nextStatus==='active'&&nextPage===1)setNeedsRead(false);}
    }catch{if(current()&&seq.current===n)setReadError(true);}
    finally{if(current()&&seq.current===n)setLoading(false);}
  }
  async function issue(){
    if(lock.current||needsRead||token||unknown||loading)return;
    if(!confirm('Выдать новый ключ загрузки? Секрет показывается только один раз.'))return;
    lock.current=true;setWriting(true);setReceipt('');setNeedsRead(true);
    try{
      const r=await api('POST','/api/admin/mini-research/keys',{});
      if(!current())return;
      if(!r||typeof r.id!=='string'||typeof r.token!=='string'||!r.token)throw Error('response');
      setToken(r.token);setReceipt('Ключ выдан сервером · '+r.id);
    }catch{if(current()){setUnknown(true);setReceipt('Ответ о выдаче не подтверждён. Сначала проверьте действующие ключи; секрет потерянного ответа восстановить нельзя.');}}
    finally{if(current()){await refresh('active',1);if(current())setWriting(false);}lock.current=false;}
  }
  async function revoke(id:string){
    if(lock.current||loading||needsRead||!confirm('Отозвать ключ '+id+'?'))return;
    lock.current=true;setWriting(true);setNeedsRead(true);setReceipt('');
    try{const r=await api('POST','/api/admin/mini-research/keys/'+encodeURIComponent(id)+'/revoke',{});
      if(current())setReceipt(r?.ok===true?'Отзыв подтверждён сервером.':'Ответ об отзыве не подтверждён.');
    }catch{if(current())setReceipt('Ответ об отзыве не подтверждён. Проверьте свежий список.');}
    finally{if(current()){await refresh('active',1);if(current())setWriting(false);}lock.current=false;}
  }
  return <section className="card stack" aria-label="Исследовательские ключи Mini">
    <h2>Ключи загрузки Mini</h2>
    <button className="btn small" disabled={writing||loading||!!token||needsRead||unknown} onClick={()=>void issue()}>Выдать ключ загрузки Mini</button>
    {receipt&&<p role="status">{receipt}</p>}
    {token&&<p>Секрет показывается один раз. Введите его на телефоне: <code style={{overflowWrap:'anywhere'}}>{token}</code> <button className="btn ghost small" onClick={()=>setToken('')}>Скрыть секрет</button></p>}
    {unknown&&!needsRead&&<button className="btn ghost small" onClick={()=>{if(confirm('Вы проверили список? Возможный ключ с потерянным секретом следует отозвать перед новой выдачей.'))setUnknown(false);}}>Подтвердить сверку перед новой выдачей</button>}
    {needsRead&&<p className="note">До подтверждения списка действующих ключей повторная выдача заблокирована.</p>}
    <div className="row"><button className="btn ghost small" aria-expanded={open} disabled={writing} onClick={()=>open?setOpen(false):void refresh(status,page)}>{open?'Свернуть список ключей':'Список ключей'}</button>
      {needsRead&&<button className="btn ghost small" disabled={writing||loading} onClick={()=>void refresh('active',1)}>Перечитать действующие</button>}</div>
    {open&&<div className="stack" style={{maxHeight:420,overflowY:'auto',minWidth:0}}>
      <label className="stack">Статус ключей<select className="field" disabled={writing||loading} value={status} onChange={e=>void refresh(e.target.value as 'active'|'revoked',1)}><option value="active">Действующие</option><option value="revoked">Отозванные</option></select></label>
      {loading&&<p role="status">Загружаем ключи…</p>}
      {readError&&<div role="alert">Список недоступен. <button className="btn ghost small" disabled={writing||loading} onClick={()=>void refresh(status,page)}>Повторить чтение</button></div>}
      {data&&<><span className="note">Страница {data.page} · записей {data.items.length}</span>
      {!data.items.length&&<p>В этой группе нет ключей на выбранной странице.</p>}
      {data.items.map(k=><div key={k.id} className="card stack"><b style={{overflowWrap:'anywhere'}}>{k.id}</b><span>{k.revoked_at?'Отозван':'Действует'}</span><span className="note">Создан: {miniAdminMsk(k.created_at)}</span>{k.revoked_at&&<span className="note">Отозван: {miniAdminMsk(k.revoked_at)}</span>}
        {!k.revoked_at&&<button className="btn ghost small" disabled={writing||loading||needsRead} onClick={()=>void revoke(k.id)}>Отозвать</button>}</div>)}
      <div className="between"><button className="btn ghost small" disabled={writing||loading||page<=1} onClick={()=>void refresh(status,page-1)}>Назад</button><button className="btn ghost small" disabled={writing||loading||!data.hasMore} onClick={()=>void refresh(status,page+1)}>Далее</button></div></>}
      {!data&&page>1&&<button className="btn ghost small" disabled={writing||loading} onClick={()=>void refresh(status,page-1)}>Назад</button>}
    </div>}
  </section>;
}
