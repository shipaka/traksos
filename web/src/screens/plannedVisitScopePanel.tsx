import {useEffect,useRef,useState} from 'react';
import {get,post} from '../api.ts';
import {usePrivateRead} from './privateRead20261124.ts';
import {PlannedVisitEstimatePanel} from './plannedVisitEstimatePanel.tsx';
import {PlannedVisitPricePanel} from './plannedVisitPricePanel.tsx';
import {checkScope,checkScopeDecision,type Shared} from './plannedVisitScopeValidation.ts';
import type {Negotiation} from './plannedVisitNegotiationValidation.ts';
const root='/api/planned-visits/negotiations';
const rub=(v:number)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(v/100);
export function PlannedVisitScopePanel({row,userId,disabled}:{row:Negotiation;userId:string;disabled:boolean}){
  const path=root+'/'+encodeURIComponent(row.id)+'/scope';
  const read=usePrivateRead(async()=>checkScope(await get(path+'?version='+row.version),row),'planned-scope:'+userId+':'+row.id+':'+row.version+':'+row.side,e=>e?.type==='reservation',true);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[pending,setPending]=useState<{scope:Shared;accept:boolean}|null>(null);
  const lock=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const expired=Date.parse(row.startsAt)<=Date.now();
  async function decide(scope:Shared,accept:boolean){
    if(lock.current||disabled||!navigator.onLine||expired)return;
    lock.current=true;setBusy(true);setError('');setPending({scope,accept});
    try{
      checkScopeDecision(await post(path+'/decision',{version:row.version,scopeId:scope.scopeId,accept}),row,scope,accept);
      if(alive.current){setPending(null);await read.reload();}
    }catch(e){if(alive.current)setError(e instanceof Error?e.message:'Решение не подтверждено');}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  }
  if(row.status!=='selected')return null;
  const scope=read.data?.kind==='planned_scope'?read.data:null;
  return <section className="card stack" aria-label="Условия планового выезда">
    <h3>Условия выезда</h3>
    <p className="note">Согласие с предварительными условиями не резервирует время, не создаёт заказ и не разрешает списание денег.</p>
    {read.error&&<p role="alert">{read.error}</p>}{error&&<p role="alert">{error}</p>}
    {read.loading&&<p role="status">Проверяем условия…</p>}
    {pending&&!busy&&<div className="stack">
      <button type="button" className="btn ghost" disabled={disabled||expired} onClick={()=>void decide(pending.scope,pending.accept)}>Повторить то же решение</button>
      <button type="button" className="btn ghost small" onClick={()=>{setPending(null);setError('');void read.reload();}}>Проверить без повтора</button>
    </div>}
    <button type="button" className="btn ghost small" disabled={busy||!!pending} onClick={()=>void read.reload()}>Обновить условия</button>
    {read.data?.kind==='planned_scope_empty'&&(row.side==='owner'?
      <div hidden={read.loading}><PlannedVisitEstimatePanel key={userId+':'+row.id+':'+row.version} row={row} disabled={disabled||expired||read.loading} onShared={()=>void read.reload()}/></div>:
      <p className="note">Владелец ещё не передал описание и расчёт.</p>)}
    {scope&&!read.loading&&<>
      <b>{scope.decision==='accepted'?'Мастер согласился с предварительными условиями':scope.decision==='declined'?'Мастер отклонил предварительные условия':'Ожидается решение мастера'}</b>
      <span>Адрес: {scope.snapshot.site.address}</span>
      <span style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>Работы: {scope.description}</span>
      <span>Выезд: {rub(scope.snapshot.tariff.callOut)}</span>
      <span>Сервисный сбор клиента: {rub(scope.snapshot.clientFee)}</span>
      {scope.snapshot.tariff.hour!==null&&<span>Ориентир за час: {rub(scope.snapshot.tariff.hour)}</span>}
      <span>Выезд со сбором: {rub(scope.snapshot.callOutWithFee)}</span>
      {scope.capacity.overlap&&<p role="status" className="banner warn">Есть пересечение с подтверждённым интервалом TrakSOS.</p>}
      {scope.capacity.activeJob&&<p role="status" className="banner warn">Есть незавершённый выезд; время нельзя подтвердить без дополнительной проверки.</p>}
      {!scope.capacity.overlap&&!scope.capacity.activeJob&&<p className="note">Известных пересечений и незавершённых выездов на момент проверки нет. Это не гарантия доступности; сторонние работы и буферы не учтены.</p>}
      {row.side==='performer'&&scope.decision==='pending'&&<>
        <button type="button" className="btn" disabled={disabled||busy||!!pending||expired||scope.capacity.overlap||scope.capacity.activeJob} onClick={()=>void decide(scope,true)}>Согласен с предварительными условиями</button>
        <button type="button" className="btn ghost" disabled={disabled||busy||!!pending||expired} onClick={()=>void decide(scope,false)}>Отклонить условия</button>
      </>}
      <p className="note">Для изменения описания, адреса или стоимости потребуется новая версия предложения.</p>
      {scope.decision==='accepted'&&<PlannedVisitPricePanel key={scope.scopeId} row={row} scope={scope} userId={userId} disabled={disabled||busy||!!pending}/>}
    </>}
  </section>;
}
