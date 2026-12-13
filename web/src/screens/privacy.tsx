// Персональные данные: что собираем и зачем, скачать, исправить, удалить аккаунт.
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get, getToken, post, del, fmtTime, ApiError } from '../api.ts';
import { useAction, useMe, Back } from '../ui.tsx';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';

const WHAT: [string, string][] = [
  ['Телефон', 'SMS только при регистрации и восстановлении доступа; обычный вход по паролю и связь по заявке; исполнителям номер не показываем'],
  ['Имя, компания, ИНН, ЭДО', 'чтобы оформлять документы на компанию — если вы их указали'],
  ['Машины', 'марка, модель, год и госномер — чтобы подобрать мастера и узнать машину на месте'],
  ['Место', 'адрес или GPS только в заявке — чтобы мастер приехал; постоянно не отслеживаем'],
  ['Заявки, чат, отзывы', 'история работ, споры и оплаты — для расчётов и разбора споров'],
  ['Исполнителям: паспорт, ИНН, фото', 'добровольная проверка личности для отметки подтверждённого профиля; налоговые сведения — по отдельным основаниям'],
];

export function Privacy() {
  const {me}=useMe();
  const token=getToken();
  if(!me||!token)return null;
  return <PrivacyAccount key={JSON.stringify([me.id,token])} token={token} owner={me.id} isDriver={!!me.owner_id}/>;
}

type DeleteStatus={deleteRequestedAt:string|null;deleteAt:string|null;graceDays:number};
function decodeDeleteStatus(value:unknown):DeleteStatus{
  const v=value as DeleteStatus|null;
  const validDate=(d:unknown):d is string=>typeof d==='string'&&Number.isFinite(Date.parse(d));
  if(!v||typeof v!=='object'||!Number.isInteger(v.graceDays)||v.graceDays<=0||
    !(v.deleteRequestedAt===null&&v.deleteAt===null||validDate(v.deleteRequestedAt)&&validDate(v.deleteAt)))
    throw new Error('Invalid privacy status');
  return v;
}

function PrivacyAccount({token,owner,isDriver}:{token:string;owner:string;isDriver:boolean}){
  const alive=useRef(true),lock=useRef(false);
  useLayoutEffect(()=>{alive.current=true;return ()=>{alive.current=false;};},[]);
  const current=()=>alive.current&&getToken()===token;
  // This component is keyed by account and bearer. Old in-flight snapshots
  // cannot populate a new account, including when a bearer is rotated.
  const [s,setStatus]=useState<DeleteStatus|null>(null);
  const [statusError,setLoadError]=useState(false);
  const [notice,setNotice]=useState('');
  const [expected,setExpected]=useState<boolean|null>(null);
  const [busy,setBusy]=useState(false);
  const groupTitle=useRef<HTMLElement>(null),retryButton=useRef<HTMLButtonElement>(null);
  const focus=useRef<{anchor:Element|null;failed:boolean}|null>(null);
  useLayoutEffect(()=>{
    if(!focus.current||busy)return;
    const pending=focus.current;focus.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==pending.anchor)return;
    const target=(pending.failed?retryButton.current:groupTitle.current)??groupTitle.current;
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center',behavior:'instant'});
    if(target)keepQueueControlVisible(target);
  });
  const readSnapshot=()=>get<unknown>('/api/me/privacy').then(decodeDeleteStatus);
  useEffect(()=>{
    let active=true;
    readSnapshot().then(value=>{
      if(active&&current())setStatus(value);
    }).catch(()=>{
      if(active&&current())setLoadError(true);
    });
    return()=>{active=false;};
  },[owner,token]);
  const {run}=useAction();
  async function action(fn:()=>Promise<void>){
    if(lock.current||!current())return;
    lock.current=true;setBusy(true);
    try{await fn();}finally{lock.current=false;if(current())setBusy(false);}
  }
  async function download(){await action(async()=>{
    const data=await run(()=>get('/api/me/export'),'Файл готов');
    if(!data||!current())return;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `traksos-moi-dannye-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });}
  const apply=(value:DeleteStatus,wanted:boolean|null)=>{
    setStatus(value);setLoadError(false);
    if(wanted===null){setExpected(null);setNotice('');return;}
    if(Boolean(value.deleteRequestedAt)!==wanted){
      setExpected(wanted);setNotice('Результат действия не подтверждён. Показан последний сверенный статус; повторной отправки не будет.');
      return;
    }
    setExpected(null);
    // The existing dated status below already confirms a requested deletion.
    setNotice(wanted?'':'Запрос на удаление отменён.');
  };
  const reread=async(wanted:boolean|null,anchor:Element|null)=>{
    setLoadError(false);
    if(wanted!==null){setStatus(null);setNotice('Сверяем результат…');}
    try{
      const latest=await readSnapshot();
      if(!current())return;
      apply(latest,wanted);focus.current={anchor,failed:false};
    }catch{
      if(!current())return;
      setStatus(null);setLoadError(true);
      setNotice(wanted===null?'':'Результат действия пока не подтверждён. Повторить можно только сверку.');
      focus.current={anchor,failed:true};
    }
  };
  const changeDeletion=(wanted:boolean)=>void action(async()=>{
    if(!s||expected!==null||Boolean(s.deleteRequestedAt)===wanted)return;
    if(wanted){
      if(!confirm('Первое подтверждение: вы хотите закрыть аккаунт TrakSOS и отправить запрос на удаление данных?'))return;
      if(!confirm('Второе подтверждение: вы действительно уверены? Действующие заявки необходимо завершить; после подтверждения начнётся установленная законом процедура удаления.'))return;
    }
    if(!current())return;
    const anchor=document.activeElement;
    setExpected(wanted);setStatus(null);setLoadError(false);setNotice('Сверяем результат…');
    try{
      const result=decodeDeleteStatus(wanted?await post('/api/me/delete'):await del('/api/me/delete'));
      if(!current())return;
      if(Boolean(result.deleteRequestedAt)!==wanted){await reread(wanted,anchor);return;}
      apply(result,wanted);focus.current={anchor,failed:false};
    }catch(error){
      if(!current())return;
      // Preserve the server's explicit refusal when obligations are still open;
      // unlike a lost response it proves this request was not accepted.
      if(wanted&&error instanceof ApiError&&error.status===409&&
          ['active_orders','active_service_bookings','active_shop_orders','active_vehicle_requests','active_courier_deliveries'].includes(error.code)){
        await reread(null,anchor);
        if(current())setNotice(error.message);
      }else await reread(wanted,anchor);
    }
  });
  const retry=()=>void action(()=>reread(expected,document.activeElement));
  return (
    <main>
      <Back to="profile" label="Профиль" />
      <div><h1>Персональные данные</h1><div className="sub">Что мы храним, зачем, и как это скачать, исправить или удалить.</div></div>
      <div className="card">
        <b>Что собираем и зачем</b>
        <dl className="kv">{WHAT.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>)}</dl>
        <span className="note">Рекламных рассылок не делаем. Данные не продаём и не передаём третьим лицам, кроме случаев, нужных для заявки (исполнитель видит машину и место) и по закону.</span>
        <a className="note" href="#/offer/privacy">Политика обработки персональных данных →</a>
      </div>
      <button className="btn ghost" disabled={busy} onClick={download}>Скачать мои данные</button>
      <span className="note">В файл входят до 500 последних уведомлений и до 500 собственных сообщений Эфира. В разделе exportLimits файла указано общее число, число включённых записей и признак неполной выгрузки.</span>
      <button className="btn ghost" onClick={() => { location.hash = '#/profile'; }}>Исправить данные — в профиле</button>
      <div className="card">
        <b ref={groupTitle} tabIndex={-1}>Удалить аккаунт и данные</b>
        {notice&&<p role="status">{notice}</p>}
        {!s ? (
          <div className="empty" role={statusError?'alert':notice?undefined:'status'}>
            {statusError?'Не удалось получить статус удаления аккаунта':notice?null:'Загружаем статус удаления аккаунта…'}
            {statusError&&<button ref={retryButton} type="button" className="btn ghost" disabled={busy} onClick={retry}>Попробовать снова</button>}
          </div>
        ) : s.deleteRequestedAt ? (
          <>
            <span className="note" style={{ color: 'var(--warn)' }}>Запрос принят {fmtTime(s.deleteRequestedAt)}. Плановая дата — {fmtTime(s.deleteAt)}; если есть незавершённые заявки, заказы, ремонты или доставки, удаление откладывается до их закрытия. До этого можно передумать.</span>
            <button className="btn ghost" disabled={busy||expected!==null} onClick={()=>changeDeletion(false)}>Не удалять</button>
          </>
        ) : (
          <>
            <span className="note">Через {s.graceDays} дней аккаунт будет закрыт, если завершены все действующие заявки, заказы, ремонты, страхование и доставки; иначе удаление будет отложено до их закрытия. Персональные поля профиля обезличиваются; часть данных о выполненных заявках и расчётах может сохраняться в установленных законом пределах; сведения о технике и истории заказов могут быть связаны с другими участниками.</span>
            {isDriver && <span className="note">Вы водитель: машины и заказы принадлежат владельцу и останутся у него.</span>}
            <button className="btn bad" disabled={busy||expected!==null} onClick={()=>changeDeletion(true)}>Удалить аккаунт</button>
          </>
        )}
        {s&&expected!==null&&!busy&&<button type="button" ref={retryButton} className="btn ghost" onClick={retry}>Проверить статус без повтора</button>}
      </div>
    </main>
  );
}
