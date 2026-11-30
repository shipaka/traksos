import { useState } from 'react';
import { api } from '../api.ts';

type Group={group_key:Record<string,string>,events:string,occurrences:string,first_received:string,last_received:string,
  first_apk:number,latest_apk:number,status:string,revision:number,evidence:string,commit_sha:string,release_code:number|null};
const labels:Record<string,string>={NEW:'Новые',IN_REVIEW:'В исследовании',VERIFIED:'Проверено',RELEASED:'Выпущено',REJECTED:'Отклонено'};
const transitions:Record<string,string[]>={NEW:['IN_REVIEW','REJECTED'],IN_REVIEW:['NEW','VERIFIED','REJECTED'],VERIFIED:['IN_REVIEW','RELEASED'],RELEASED:['IN_REVIEW'],REJECTED:['IN_REVIEW']};
export function MiniResearchGroups(){
  const [rows,setRows]=useState<Group[]>([]),[filter,setFilter]=useState('NEW'),[page,setPage]=useState(0),[more,setMore]=useState(false);
  const [selected,setSelected]=useState<Group|null>(null),[status,setStatus]=useState(''),[evidence,setEvidence]=useState(''),[commit,setCommit]=useState(''),[version,setVersion]=useState('');
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  async function run(fn:()=>Promise<void>){setBusy(true);setMessage('');try{await fn();}catch{setMessage('Операция не выполнена. Обновите список; проверьте поля и опубликованный релиз.');}finally{setBusy(false);}}
  async function load(p:number,f:string){const result=await api<{items:Group[],more:boolean}>('GET','/api/admin/mini-research/groups?status='+encodeURIComponent(f)+'&page='+p);
    setRows(result.items);setMore(result.more);setPage(p);setFilter(f);setSelected(null);}
  function choose(g:Group){setSelected(g);setStatus(transitions[g.status]?.[0]??'');setEvidence(g.evidence);setCommit(g.commit_sha);setVersion('');}
  async function download(g:Group){
    const items:unknown[]=[];let after:string|undefined;
    for(let i=0;i<200;i++){
      const result:{items:unknown[],next:string|null}=await api('POST','/api/admin/mini-research/group-export',{group:g.group_key,...(after?{after}:{})});
      items.push(...result.items);
      if(!result.next){
        const body={schema:1,exportedAt:new Date().toISOString(),group:g.group_key,review:{status:g.status,evidence:g.evidence,commit:g.commit_sha,releaseCode:g.release_code},items};
        const url=URL.createObjectURL(new Blob([JSON.stringify(body,null,2)],{type:'application/json'}));
        const a=document.createElement('a');a.href=url;a.download='traksos-mini-case.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
        setMessage('Скачано событий: '+items.length);return;
      }
      if(after===result.next)throw Error('cursor');after=result.next;
    }
    throw Error('export limit');
  }
  return <section className="card"><h2>Очередь исследований по группам</h2>
    <p>Совпадение всех технических полей; версия APK учитывается отдельно. Статус не подтверждает физическую совместимость.</p>
    <label>Статус <select value={filter} disabled={busy} onChange={e=>void run(()=>load(0,e.target.value))}>
      <option value="ALL">Все</option>{Object.entries(labels).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
    <button disabled={busy} onClick={()=>void run(()=>load(0,filter))}>Обновить список</button>
    {rows.map(g=><div key={JSON.stringify(g.group_key)} className="card">
      <strong>{[g.group_key.maker,g.group_key.part,g.group_key.token].filter(Boolean).join(' · ')||'Неизвестный блок'}</strong>
      <p>{g.group_key.vehicle} · {g.group_key.route} · {g.group_key.format} · {g.group_key.origin}</p>
      <p>HW: {g.group_key.hw||'—'} · SW: {g.group_key.sw||'—'} · {g.group_key.reason}</p>
      <p>{labels[g.status]} · событий {g.events} · повторов {g.occurrences} · APK {g.first_apk}–{g.latest_apk}</p>
      <button disabled={busy} onClick={()=>choose(g)}>Решение</button> <button disabled={busy} onClick={()=>void run(()=>download(g))}>Скачать группу JSON</button>
    </div>)}
    <button disabled={busy||page===0} onClick={()=>void run(()=>load(page-1,filter))}>Назад</button>
    <button disabled={busy||!more} onClick={()=>void run(()=>load(page+1,filter))}>Далее</button>
    {selected&&<div className="card"><h3>Решение по выбранной группе</h3><p>{selected.group_key.maker} {selected.group_key.part} {selected.group_key.token}</p>
      <label>Новый статус <select value={status} onChange={e=>setStatus(e.target.value)} disabled={busy}>{(transitions[selected.status]??[]).map(v=><option key={v} value={v}>{labels[v]}</option>)}</select></label>
      <label>Источник / обоснование <textarea maxLength={800} value={evidence} onChange={e=>setEvidence(e.target.value)} disabled={busy}/></label>
      <label>SHA коммита (40 символов) <input maxLength={40} value={commit} onChange={e=>setCommit(e.target.value)} disabled={busy}/></label>
      {status==='RELEASED'&&<label>Опубликованный versionCode <input type="number" min={1} value={version} onChange={e=>setVersion(e.target.value)} disabled={busy}/></label>}
      <button disabled={busy||!status} onClick={()=>void run(async()=>{
        await api('POST','/api/admin/mini-research/review',{group:selected.group_key,revision:selected.revision,status,evidence,commitSha:commit.trim(),releaseCode:status==='RELEASED'?Number(version):null});
        await load(page,filter);setMessage('Решение сохранено');
      })}>Сохранить решение</button><button disabled={busy} onClick={()=>setSelected(null)}>Отмена</button></div>}
    {message&&<p>{message}</p>}
  </section>;
}
