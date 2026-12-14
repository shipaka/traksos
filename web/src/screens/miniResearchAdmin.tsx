import { useState } from 'react';
import { api } from '../api.ts';
import { MiniResearchGroups } from './miniResearchGroups.tsx';
import { MiniDisplayResearch } from './miniDisplayResearch.tsx';
import { MiniRepairCatalogReview } from './miniRepairCatalogReview.tsx';
import { SpecialFieldReview } from './specialFieldReview.tsx';

export function MiniResearchAdmin(){
  const [message,setMessage]=useState(''),[token,setToken]=useState(''),[keys,setKeys]=useState<any[]>([]),[busy,setBusy]=useState(false);
  async function run(fn:()=>Promise<void>){setBusy(true);setMessage('');try{await fn();}catch{setMessage('Операция не выполнена');}finally{setBusy(false);}}
  const refresh=async()=>setKeys(await api('GET','/api/admin/mini-research/keys'));
  return <main><h1>Mini Diagnostic — исследования</h1><p>Непроверенные случаи для пополнения базы. Не подтверждают совместимость ЭБУ.</p>
    <div className="card"><button disabled={busy} onClick={()=>void run(async()=>{const r=await api('POST','/api/admin/mini-research/keys',{});setToken(r.token);await refresh();})}>Выдать ключ загрузки Mini</button>
    {token&&<p>Ключ показывается один раз. Введите его на телефоне: <code style={{overflowWrap:'anywhere'}}>{token}</code> <button onClick={()=>setToken('')}>Скрыть</button></p>}
    <button disabled={busy} onClick={()=>void run(refresh)}>Список ключей</button>
    {keys.map(k=><p key={k.id}>{k.id} · {k.revoked_at?'отозван':'действует'} {!k.revoked_at&&<button disabled={busy} onClick={()=>{if(confirm('Отозвать ключ?'))void run(async()=>{await api('POST','/api/admin/mini-research/keys/'+k.id+'/revoke',{});await refresh();});}}>Отозвать</button>}</p>)}</div>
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
    <SpecialFieldReview />
    <p>Проверенные расшифровки вносятся в исходный каталог отдельно, затем выпускается подписанный APK. Метаданные опубликованной версии задаются на сервере после подтверждения публикации в RuStore.</p><a href="#/admin">Назад</a></main>;
}
