import { useEffect,useState } from 'react';
import { get,post } from '../api.ts';
import { useReviewSession } from './techbaseEcuReviewSession.ts';
import { readReviewQueue,readReviewDetail,reviewDecision,reviewAck,type ReviewDetail,type QueueItem } from './techbaseEcuReviewView.ts';
import type { IndexRow } from './techbaseEcuAdminView.ts';
const root='/api/techbase/ecu-review';
function ReviewRows({rows}:{rows:IndexRow[]}){
  const [page,setPage]=useState(0);
  return <div className="stack">
    <p className="note">Записей: {rows.length}. Проверьте точную маркировку, ревизию, альтернативные номера и первоисточник. Это не заключение о совместимости.</p>
    {rows.slice(page*20,page*20+20).map(r=><article className="card stack" key={JSON.stringify([r.documentId,r.manufacturer,r.partNumber,r.revision])}>
      <b>{r.manufacturer} · {r.partNumber} · {r.revision}</b>
      <span className="note">{r.documentId}</span><span>Альтернативы: {r.aliases.join(', ')||'нет'}</span>
      <span>Источник: {r.sourceLocator}</span><span>Права: {r.rightsReference}</span><span>Дата проверки: {r.reviewedOn}</span>
    </article>)}
    <div className="row"><button className="btn ghost small" disabled={!page} onClick={()=>setPage(p=>p-1)}>Назад</button>
    <span className="note">{page+1} / {Math.ceil(rows.length/20)}</span>
    <button className="btn ghost small" disabled={(page+1)*20>=rows.length} onClick={()=>setPage(p=>p+1)}>Далее</button></div>
  </div>;
}
export function EcuReviewerWorkspace(){
  const [enabled,setEnabled]=useState(false),[opened,setOpened]=useState(false);
  const [queue,setQueue]=useState<ReturnType<typeof readReviewQueue>>(null),[offset,setOffset]=useState(0);
  const [detail,setDetail]=useState<ReviewDetail|null>(null),[reason,setReason]=useState(''),[confirmed,setConfirmed]=useState(false),[notice,setNotice]=useState('');
  const session=useReviewSession(()=>{setEnabled(false);setOpened(false);setQueue(null);setOffset(0);setDetail(null);setReason('');setConfirmed(false);setNotice('');});
  useEffect(()=>{
    const check=async()=>{
      if(document.visibilityState!=='visible')return;
      const live=session.ticket();
      try{const x=await get<unknown>(root+'/capability');
        if(live())setEnabled(!!x&&typeof x==='object'&&'enabled' in x&&x.enabled===true);
      }catch{if(live())setEnabled(false);}
    };
    void check();
    document.addEventListener('visibilitychange',check);
    return()=>document.removeEventListener('visibilitychange',check);
  },[]);
  async function load(live:()=>boolean,page:number){
    const x=await get<unknown>(root+'/queue?offset='+page);if(!live())return;
    const q=readReviewQueue(x,page);if(!q)throw Error('invalid_review_queue');
    setQueue(q);setOffset(page);
  }
  function refresh(page=0){
    setDetail(null);setConfirmed(false);setReason('');setNotice('');setQueue(null);
    void session.run(live=>load(live,page));
  }
  function inspect(t:QueueItem){
    void session.run(async live=>{
      setDetail(null);setReason('');setConfirmed(false);setNotice('');
      const x=await get<unknown>(root+'/task/'+encodeURIComponent(t.id));if(!live())return;
      const d=readReviewDetail(x,t);if(!d)throw Error('invalid_review_detail');setDetail(d);
    });
  }
  function decide(action:'approve'|'reject'|'withdraw'){
    if(!detail||!confirmed)return;
    const payload=reviewDecision(detail,action,reason);if(!payload)return;
    const old=detail;
    void session.run(async live=>{
      setDetail(null);setConfirmed(false);setReason('');setQueue(null);setNotice('');
      const x=await post<unknown>(root+(action==='withdraw'?'/withdraw':'/decide'),payload);if(!live())return;
      if(!reviewAck(x,old,action))throw Error('invalid_review_ack');
      await load(live,0);if(live())setNotice(action==='approve'?'Заключение передано администратору. Публикация ещё не выполнена.':action==='reject'?'Материал отклонён.':'Заключение отозвано.');
    });
  }
  if(!enabled)return null;
  return <section className="card stack techbase-filter">
    <h2>Проверка материалов ЭБУ</h2><p className="note">Только назначенные вам задания. Нет административного доступа или права публикации.</p>
    {!opened?<button className="btn ghost" onClick={()=>{setOpened(true);refresh();}}>Мои задания</button>:<>
      <button className="btn ghost small" disabled={session.busy} onClick={()=>refresh()}>Обновить задания</button>
      {queue&&<div className="stack">{queue.items.map(t=><button className="btn ghost" key={t.id} disabled={session.busy} onClick={()=>inspect(t)}>
        {t.state==='pending'?'На проверке':'Заключение выдано'} · {t.snapshotId.slice(0,8)} · до {t.expiresAt.slice(0,10)}
      </button>)}
      {!queue.items.length&&<p className="note">Доступных заданий на этой странице нет.</p>}
      <div className="row"><button className="btn ghost small" disabled={session.busy||!offset} onClick={()=>refresh(Math.max(0,offset-50))}>Назад</button>
      <button className="btn ghost small" disabled={session.busy||queue.nextOffset===null} onClick={()=>refresh(queue.nextOffset!)}>Далее</button></div></div>}
      {detail&&<div className="card stack">
        <h3>Материалы задания {detail.id.slice(0,8)}</h3><span className="note">SHA-256: {detail.digest}</span>
        <ReviewRows key={detail.id} rows={detail.rows}/>
        <label className="stack">Основание решения<textarea className="field" maxLength={500} disabled={session.busy} value={reason} onChange={e=>{setReason(e.target.value);setConfirmed(false);}}/></label>
        <label><input type="checkbox" checked={confirmed} disabled={session.busy} onChange={e=>setConfirmed(e.target.checked)}/> Проверил сведения и понимаю последствия решения</label>
        {detail.state==='pending'&&<div className="row">
          <button className="btn" disabled={session.busy||!confirmed||!reviewDecision(detail,'approve',reason)} onClick={()=>decide('approve')}>Подтвердить</button>
          <button className="btn ghost" disabled={session.busy||!confirmed||!reviewDecision(detail,'reject',reason)} onClick={()=>decide('reject')}>Отклонить</button></div>}
        <button className="btn ghost" disabled={session.busy||!confirmed||!reviewDecision(detail,'withdraw',reason)} onClick={()=>decide('withdraw')}>Отозвать заключение / задание</button>
      </div>}
      {session.busy&&<p role="status">Загрузка…</p>}{session.error&&<p className="banner warn" role="alert">{session.error}</p>}{notice&&<p role="status">{notice}</p>}
    </>}
  </section>;
}
