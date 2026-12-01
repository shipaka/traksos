import { useEffect, useState } from 'react';
import { decodePartsView, partStateLabels, reviewSelection,
  type PartsGrant, type PartsEnvelope } from './fleetDefectPartsView.ts';

type ReviewRequest=NonNullable<ReturnType<typeof reviewSelection>>;
type Props={grant:PartsGrant|null;envelope:PartsEnvelope|null;
  // Parent must synchronously check session/epoch/generation, retain any
  // pending request and open an explicit confirmation workflow. This
  // callback never means a review was submitted or accepted.
  isCurrent:(grant:PartsGrant)=>boolean;
  onRequestReview?:(request:ReviewRequest)=>void;
  onRefresh:()=>void;
};
const count=(n:number|null)=>n===null?'Нет подтверждённых данных':n.toLocaleString('ru-RU')+' шт.';

// Optional, unmounted view. No new navigation, styles or persistence.
export function FleetDefectPartsPanel({grant,envelope,isCurrent,onRequestReview,onRefresh}:Props){
  const [,tick]=useState(0);
  useEffect(()=>{
    const update=()=>tick(n=>n+1);
    const timer=window.setInterval(update,1000);
    document.addEventListener('visibilitychange',update);
    window.addEventListener('traksos-auth-external-change',update);
    window.addEventListener('traksos-auth-expired',update);
    window.addEventListener('offline',update);
    return()=>{
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',update);
      window.removeEventListener('traksos-auth-external-change',update);
      window.removeEventListener('traksos-auth-expired',update);
      window.removeEventListener('offline',update);
    };
  },[]);
  const live=()=>!!grant&&isCurrent(grant)&&!document.hidden&&navigator.onLine;
  if(!grant||!live())return null;
  const view=decodePartsView(grant,envelope,performance.now());
  function request(lineId:string){
    if(!grant||!live()||!onRequestReview)return;
    const fresh=decodePartsView(grant,envelope,performance.now());
    if(!fresh)return;
    const selection=reviewSelection(grant,fresh,lineId);
    if(selection)onRequestReview(selection);
  }
  return <section className="card stack" aria-label="Запчасти по дефектной ведомости">
    <h3>Запчасти по ведомости</h3>
    <p className="note">Редакция {grant.revision}. Список для планирования, не заказ и не допуск ТС к эксплуатации.</p>
    {!view?<div className="stack">
      <p role="status">Актуальный список недоступен. Обновите данные.</p>
      <button type="button" className="btn ghost" onClick={()=>{if(live())onRefresh()}}>Обновить</button>
    </div>:<>
      {view.lines.length===0&&<p>Детали пока не выбраны.</p>}
      {view.lines.map(l=><article key={l.lineId} className="card stack">
        <b>{l.component}</b><p>Артикул: {l.article} · {count(l.quantity)}</p>
        <p>{partStateLabels[l.state]}</p>
        {grant.canRequestReview&&onRequestReview&&reviewSelection(grant,view,l.lineId)&&
          <button type="button" className="btn ghost" onClick={()=>request(l.lineId)}>
            {l.state==='needs_compatibility'?'Запросить проверку':'Открыть подтверждение'}
          </button>}
      </article>)}
      <h3>Потребность по складу</h3>
      <p className="note">Оценка общего плана автопарка, не резервирование. Закупка согласуется отдельно.</p>
      {view.state==='unavailable'&&<p role="status">Связь со складом не подтверждена.</p>}
      {view.state==='partial'&&<p role="status">Данные неполные; неизвестные количества не считаются нулём.</p>}
      {view.groups.map(g=><article key={g.demandRef} className="card stack">
        <b>{view.lines.filter(l=>g.sourceLineIds.includes(l.lineId)).map(l=>l.article).join(' / ')}</b>
        <p>Потребность: {count(g.required)}</p>
        <p>Осталось обеспечить: {count(g.remaining)}</p>
        <p>Предложено со склада: {count(g.suggestedStock)}</p>
        <p>Дополнительная нехватка: {count(g.additionalShortfall)}</p>
      </article>)}
      {view.unlinkedLineIds.length>0&&<p>Без подтверждённой складской связи: {view.unlinkedLineIds.length} строк.</p>}
      <button type="button" className="btn ghost" onClick={()=>{if(live())onRefresh()}}>Обновить</button>
    </>}
  </section>;
}
