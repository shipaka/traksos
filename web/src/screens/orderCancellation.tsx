import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getToken, post } from '../api.ts';
import { keepQueueControlVisible } from './queueControlVisibility20261211.ts';

type CancelPhase='idle'|'sending'|'checking'|'settled'|'unknown'|'confirmed';
export function useOrderCancelDraft(){
  const [open,setOpen]=useState(false),[reason,setReason]=useState('');
  const [phase,setPhase]=useState<CancelPhase>('idle');
  const phaseRef=useRef<CancelPhase>('idle');
  const focus=useRef<string|null>(null);
  const started=useRef(false),alive=useRef(true);
  const token=useRef(getToken());
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  const current=()=>alive.current&&token.current===getToken();
  const change=(next:CancelPhase)=>{phaseRef.current=next;setPhase(next);};
  return {open,setOpen,reason,setReason,phase,phaseRef,change,focus,started,current};
}
type CancelDraft=ReturnType<typeof useOrderCancelDraft>;
export function Cancel({ id, status, consult, onDone, draft }: { id: string; status: string; consult?: boolean;
  onDone: () => void|Promise<void>; draft?:CancelDraft }) {
  const local=useOrderCancelDraft();
  const d=draft??local;
  const {open,reason,phase}=d;
  const box=useRef<HTMLElement>(null),trigger=useRef<HTMLButtonElement>(null);
  const checking=phase==='sending'||phase==='checking'||phase==='settled';
  const uncertain=phase==='unknown';
  const locked=phase!=='idle';
  useLayoutEffect(()=>{
    // This state lives in the keyed order owner; keep the draft when the
    // actionable order UI briefly unmounts while its authorization is read.
    const active=document.activeElement;
    if(active!==document.body&&active!==trigger.current&&!box.current?.contains(active))return;
    const hint=d.focus.current;
    if(!hint)return;
    const target=open?(box.current?.querySelector<HTMLElement>('[data-cancel-focus="'+hint+'"]')
      ??box.current?.querySelector<HTMLElement>('[data-cancel-focus="title"]')):trigger.current;
    if(target&&target!==active){target.focus();if(window.CSS?.supports?.('selector(:focus-visible)'))keepQueueControlVisible(target);}
  },[open,phase]); // eslint-disable-line
  const reasons = consult ? ['Разобрался сам', 'Мастер не отвечает', 'Долго ждать', 'Ошибся с заявкой'] : ['Завелась сама', 'Нашёл другого мастера', 'Долго ждать', 'Ошибся с заявкой'];
  async function check(){
    if(!d.current())return;
    d.change('checking');
    try{await onDone();}
    finally{
      if(d.current()&&d.phaseRef.current==='checking')d.change('settled');
    }
  }
  async function send(){
    if(!d.current()||d.started.current||d.phaseRef.current!=='idle'||!reasons.includes(reason))return;
    d.started.current=true;d.change('sending');
    try{await post('/api/orders/'+encodeURIComponent(id)+'/cancel',{reason});}
    catch{/* A missing receipt is not evidence that the order was not cancelled. */}
    finally{if(d.current())await check();}
  }
  if(!open&&!locked)return <button ref={trigger} className="btn ghost" onClick={()=>{d.focus.current='title';d.setOpen(true);}}>Отменить заявку</button>;
  return <section ref={box} className="card stack order-cancel-panel" aria-label="Отмена заявки"
    onFocusCapture={e=>{if(e.target instanceof HTMLElement&&e.target.dataset.cancelFocus)d.focus.current=e.target.dataset.cancelFocus;}}>
    <h2 tabIndex={-1} data-cancel-focus="title">Отменить заявку?</h2>
    {checking&&<p role="status" className="note">{phase==='sending'?'Отправляем отмену. Действие уже нельзя отозвать здесь.':'Сверяем состояние заявки с сервером.'}</p>}
    {uncertain&&<>
      <p role="status" className="note">Отмена не подтверждена. Проверьте состояние заявки. Повторно запрос не отправляется.</p>
      <button type="button" className="btn ghost" data-cancel-focus="read" onClick={()=>{if(d.phaseRef.current==='unknown')void check();}}>Проверить состояние заявки</button>
    </>}
    {phase==='confirmed'&&<p role="status">Заявка отменена. Сведения о расчёте проверяются отдельно.</p>}
    {!locked&&<>
      {!consult && <div className="stack">
        <b>Условия отмены выезда</b>
        <span className="note">До назначения исполнителя — 0% стоимости выезда. Принял заявку, но не выехал — 25%. Выехал, но не достиг половины маршрута — 50%. Проехал половину маршрута или прибыл — 100%.</span>
        <span className="note">Процент применяется к согласованной стоимости выезда. Сервисный сбор и возврат предоплаты рассчитываются отдельно по условиям заявки. Если GPS не позволяет достоверно определить этап, расчёт может потребовать проверки.</span>
        <span className="note">Это правила, а не окончательная сумма списания. Итог зависит от подтверждённого этапа на момент отмены; сведения о платеже и возврате будут доступны в заявке.</span>
      </div>}
      {status !== 'searching' && consult && <span className="note">Если мастер не вышел на связь — отменяйте, деньги не спишутся.</span>}
      <div className="order-cancel-reasons" role="group" aria-label="Причина отмены">{reasons.map((r,i) =>
        <button type="button" key={r} className="chip" data-cancel-focus={'reason-'+i}
          onFocus={e=>keepQueueControlVisible(e.currentTarget)} aria-pressed={reason===r} onClick={()=>d.setReason(r)}>{r}</button>)}</div>
      <button type="button" className="btn bad order-cancel-confirm" data-cancel-focus="send" disabled={!reason}
        onFocus={e=>keepQueueControlVisible(e.currentTarget)} onClick={()=>void send()}>Отменить</button>
      <button type="button" className="btn ghost" data-cancel-focus="back" onFocus={e=>keepQueueControlVisible(e.currentTarget)}
        onClick={()=>{d.setReason('');d.focus.current='trigger';d.setOpen(false);}}>Не отменять</button>
    </>}
  </section>;
}
