import { useEffect, useRef, useState } from 'react';
import { getToken, post } from '../api.ts';
import { decodeEcuResult, ecuRequest, type EcuForm, type EcuDisplayDocument, type EcuDisplayResult } from './techbaseEcuView.ts';

const empty:EcuForm={manufacturer:'',partNumber:'',revision:''};
const messages:Record<EcuDisplayResult['status'],string>={
  unavailable:'Индекс номеров временно недоступен.',
  unknown:'В проверенной части индекса совпадений нет. Это не означает, что документа не существует.',
  ambiguous:'Номер неоднозначен. Уточните маркировку и ревизию блока.',
  revision_required:'Найдена справочная запись. Для уточнения введите ревизию блока.',
  identifier_match:'Найдены документы по номеру и ревизии. Совместимость с конкретной техникой не подтверждена.'
};
export function TechbaseEcuPanel({documents}:{documents:readonly EcuDisplayDocument[]}) {
  const [form,setForm]=useState<EcuForm>(empty);
  const [result,setResult]=useState<EcuDisplayResult|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const generation=useRef(0);
  const clear=()=>{generation.current++;setResult(null);setBusy(false);setError('');};
  useEffect(()=>{
    const reset=()=>{clear();setForm(empty);};
    const visibility=()=>{if(document.visibilityState!=='visible')reset();};
    const events=['traksos-auth-external-change','traksos-auth-expired','pagehide'];
    events.forEach(e=>window.addEventListener(e,reset));
    document.addEventListener('visibilitychange',visibility);
    return()=>{generation.current++;events.forEach(e=>window.removeEventListener(e,reset));document.removeEventListener('visibilitychange',visibility);};
  },[documents]);
  const change=(field:keyof EcuForm,value:string)=>{clear();setForm(old=>({...old,[field]:value}));};
  async function search(){
    const input=ecuRequest(form),token=getToken();
    if(!input||!token||document.visibilityState!=='visible')return;
    const id=++generation.current;
    setBusy(true);setResult(null);setError('');
    const current=()=>id===generation.current&&token===getToken()&&document.visibilityState==='visible';
    try{
      const data=await post<unknown>('/api/techbase/ecu-search',input);
      if(!current())return;
      const decoded=decodeEcuResult(data,form,documents);
      if(!decoded)throw new Error('invalid_ecu_result');
      setResult(decoded);
    }catch{if(current())setError('Не удалось выполнить поиск. Проверьте права доступа и подключение.');}
    finally{if(current())setBusy(false);}
  }
  return <section className="card stack techbase-filter" aria-label="Поиск по номеру ЭБУ">
    <h2>Поиск по номеру ЭБУ</h2>
    <p className="note">Введите данные с маркировки блока. Поиск использует только проверенную часть индекса, без передачи номера производителю.</p>
    <form className="stack" onSubmit={e=>{e.preventDefault();if(!busy)void search();}}>
      <div className="grid2">
        <label className="stack"><b>Производитель ЭБУ</b><input className="field" maxLength={80} required value={form.manufacturer} onChange={e=>change('manufacturer',e.target.value)} placeholder="Например, Haldex" /></label>
        <label className="stack"><b>Артикул блока</b><input className="field" maxLength={80} required value={form.partNumber} onChange={e=>change('partNumber',e.target.value)} /></label>
        <label className="stack"><b>Ревизия (при наличии)</b><input className="field" maxLength={80} value={form.revision} onChange={e=>change('revision',e.target.value)} /></label>
      </div>
      <button className="btn" type="submit" disabled={busy||!ecuRequest(form)}>{busy?'Ищем…':'Найти материалы'}</button>
    </form>
    {error&&<div className="banner warn" role="alert">{error}</div>}
    {result&&<div className="stack" aria-live="polite">
      <div className="techbase-context">{messages[result.status]}</div>
      {result.candidates.map(c=><article key={c.document.id} className="card stack techbase-document">
        <h3>{c.document.title}</h3>
        <p>{c.partNumber} · ревизия {c.revision} · {c.match==='exact'?'Точный номер':'Подтверждённое альтернативное обозначение'}</p>
        <p className="note">{c.document.source} · {c.document.language} · {c.document.access==='portal'?'Портал':'Открытый источник'}</p>
        <p className="note">Основание: {c.evidenceReference} · проверка {c.reviewedOn}</p>
        <p className="techbase-warning">{c.document.warning}</p>
        <a className="btn ghost small" href={c.document.url} target="_blank" rel="noopener noreferrer">Открыть первоисточник</a>
      </article>)}
    </div>}
  </section>;
}
