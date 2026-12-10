import { useState, useEffect } from 'react';
import { api } from '../api.ts';
import { MiniResearchGroups } from './miniResearchGroups.tsx';
import { MiniDisplayResearch } from './miniDisplayResearch.tsx';
import { MiniRepairCatalogReview } from './miniRepairCatalogReview.tsx';

export function MiniResearchAdmin(){
  const [message,setMessage]=useState(''),[token,setToken]=useState(''),[keys,setKeys]=useState<any[]>([]),[busy,setBusy]=useState(false);
  async function run(fn:()=>Promise<void>){setBusy(true);setMessage('');try{await fn();}catch{setMessage('Операция не выполнена');}finally{setBusy(false);}}
  const [keyOpen,setKeyOpen]=useState(false),[status,setStatus]=useState<'active'|'revoked'>('active'),[page,setPage]=useState(1);
  const [keyResult,setKeyResult]=useState<{status:string;page:number;hasMore:boolean;revision:number}|null>(null),[keyError,setKeyError]=useState(''),[keyBusy,setKeyBusy]=useState(false);
  const [keyReceipt,setKeyReceipt]=useState(''),[issued,setIssued]=useState(false),[revision,setRevision]=useState(0);
  useEffect(()=>{
    if(!keyOpen)return;
    let active=true;setKeyBusy(true);setKeyError('');
    api('GET','/api/admin/mini-research/keys?status='+status+'&page='+page).then(r=>{
      if(!r||!Array.isArray(r.items)||r.status!==status||r.page!==page||typeof r.hasMore!=='boolean')throw Error('response');
      if(active){setKeys(r.items);setKeyResult({...r,revision});}
    }).catch(()=>{if(active)setKeyError('Список ключей не обновлён. Повторите только чтение.');}).finally(()=>{if(active)setKeyBusy(false);});
    return()=>{active=false;};
  },[keyOpen,status,page,revision]);
  function refresh(){setKeyOpen(true);setRevision(n=>n+1);}
  const fresh=keyResult?.status===status&&keyResult.page===page&&keyResult.revision===revision&&!keyError&&!keyBusy;
  const stamp=(v:string)=>new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
  return <main><h1>Mini Diagnostic — исследования</h1><p>Непроверенные случаи для пополнения базы. Не подтверждают совместимость ЭБУ.</p>
    <div className="card stack"><button disabled={busy||issued} onClick={()=>void run(async()=>{
      setIssued(true);setKeyReceipt('');try{const r=await api('POST','/api/admin/mini-research/keys',{});
      if(!r||typeof r.token!=='string'||typeof r.id!=='string')throw Error('receipt');
      setToken(r.token);setKeyReceipt('Ключ выдан: '+r.id);}catch{setKeyReceipt('Результат выдачи неизвестен. Проверьте список перед новой выдачей.');}
      setStatus('active');setPage(1);refresh();
    })}>Выдать ключ загрузки Mini</button>
    {keyReceipt&&<p role="status">{keyReceipt}</p>}
    {token&&<p>Ключ показывается один раз. Введите его на телефоне: <code style={{overflowWrap:'anywhere'}}>{token}</code> <button onClick={()=>setToken('')}>Скрыть</button></p>}
    {issued&&fresh&&status==='active'&&!token&&<button disabled={busy} onClick={()=>{if(confirm('Список проверен. Разрешить отдельную новую выдачу?')){setIssued(false);setKeyReceipt('');}}}>Разрешить новую выдачу</button>}
    <button aria-expanded={keyOpen} onClick={()=>{if(keyOpen)setKeyOpen(false);else refresh();}}>{keyOpen?'Свернуть список ключей':'Список ключей'}</button>
    {keyOpen&&<div className="stack">
      <label>Статус <select value={status} onChange={e=>{setStatus(e.target.value as 'active'|'revoked');setPage(1);}}><option value="active">Действующие</option><option value="revoked">Отозванные</option></select></label>
      <button disabled={keyBusy} onClick={refresh}>Обновить список</button>
      {keyBusy&&<p role="status">Загрузка ключей…</p>}{keyError&&<p role="alert">{keyError}</p>}
      {keyResult&&!fresh&&<p>Последняя подтверждённая страница: {keyResult.status==='active'?'действующие':'отозванные'}, {keyResult.page}. Данные не актуализированы.</p>}
      <div style={{maxHeight:'20rem',overflowY:'auto',overflowWrap:'anywhere'}} tabIndex={0} aria-label="Список ключей">
      {keys.map(k=><p key={k.id}>{k.id} · {k.revoked_at?'отозван':'действует'}<br/>Создан: {stamp(k.created_at)}{k.revoked_at&&<> · Отозван: {stamp(k.revoked_at)}</>} {!k.revoked_at&&<button disabled={busy||!fresh} onClick={()=>{if(confirm('Отозвать ключ?'))void run(async()=>{await api('POST','/api/admin/mini-research/keys/'+encodeURIComponent(k.id)+'/revoke',{});refresh();});}}>Отозвать</button>}</p>)}
      {fresh&&!keys.length&&<p>На этой странице ключей нет.</p>}</div>
      <div className="between"><button disabled={keyBusy||page<=1} onClick={()=>setPage(n=>n-1)}>Назад</button><span>Страница {page}</span><button disabled={!fresh||!keyResult?.hasMore} onClick={()=>setPage(n=>n+1)}>Далее</button></div>
    </div>}</div>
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
