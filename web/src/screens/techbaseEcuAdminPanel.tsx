import { useEffect,useRef,useState } from 'react';
import { get,post,getToken } from '../api.ts';
import { EcuAdminReviewActions } from './techbaseEcuReviewWorkspace.tsx';
import { importRows,readIndexList,readIndexPreview,readIndexDetail,indexDecision,readIndexAck,readIndexTransition,
  type IndexList,type IndexPreview,type IndexDetail,type IndexRow } from './techbaseEcuAdminView.ts';
const root='/api/admin/techbase/ecu-index';
function Rows({rows}:{rows:IndexRow[]}){
  const [page,setPage]=useState(0);
  return <div className="stack">
    <p className="note">Записей: {rows.length}. Проверяйте каждую запись по оригинальному документу и основанию прав.</p>
    {rows.slice(page*20,page*20+20).map(r=><div className="card stack" key={JSON.stringify([r.documentId,r.manufacturer,r.partNumber,r.revision])}>
      <b>{r.manufacturer} · {r.partNumber} · ревизия {r.revision}</b>
      <span className="note">Карточка: {r.documentId}</span>
      <span>Альтернативы: {r.aliases.join(', ')||'нет'}</span>
      <span>Источник: {r.sourceLocator}</span><span>Права: {r.rightsReference}</span>
      <span className="note">Проверка: {r.reviewedOn}</span>
    </div>)}
    <div className="row"><button className="btn ghost small" disabled={page===0} onClick={()=>setPage(p=>p-1)}>Назад</button>
    <span className="note">{page+1} / {Math.ceil(rows.length/20)}</span>
    <button className="btn ghost small" disabled={(page+1)*20>=rows.length} onClick={()=>setPage(p=>p+1)}>Далее</button></div>
  </div>;
}
export function EcuIndexAdminPanel({actorId}:{actorId:string}){
  const [enabled,setEnabled]=useState(false),[opened,setOpened]=useState(false);
  const [independent,setIndependent]=useState(false);
  const [list,setList]=useState<IndexList|null>(null),[offset,setOffset]=useState(0);
  const [text,setText]=useState(''),[preview,setPreview]=useState<IndexPreview|null>(null);
  const [detail,setDetail]=useState<IndexDetail|null>(null),[reason,setReason]=useState('');
  const [confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[notice,setNotice]=useState('');
  const serial=useRef(0),working=useRef(false);
  const retry=useRef<{text:string;digest:string;requestId:string}|null>(null);
  function reset(){
    serial.current++;working.current=false;retry.current=null;setEnabled(false);setIndependent(false);setOpened(false);
    setList(null);setOffset(0);setText('');setPreview(null);setDetail(null);setReason('');
    setConfirm(false);setBusy(false);setError('');setNotice('');
  }
  function ticket(){
    const n=++serial.current,token=getToken();
    return ()=>!!token&&n===serial.current&&getToken()===token&&document.visibilityState==='visible';
  }
  async function capability(){
    const live=ticket();
    try{const data=await get<unknown>('/api/admin/techbase/ecu-capability');
      if(live()){
        setEnabled(!!data&&typeof data==='object'&&'enabled' in data&&data.enabled===true);
        setIndependent(!!data&&typeof data==='object'&&'independentReview' in data&&data.independentReview===true);
      }
    }catch{if(live())setEnabled(false);}
  }
  useEffect(()=>{
    const visibility=()=>{reset();if(document.visibilityState==='visible')void capability();};
    const hide=()=>reset();
    const events=['traksos-auth-external-change','traksos-auth-expired','pagehide'];
    events.forEach(e=>window.addEventListener(e,hide));document.addEventListener('visibilitychange',visibility);
    void capability();
    return()=>{serial.current++;working.current=false;events.forEach(e=>window.removeEventListener(e,hide));document.removeEventListener('visibilitychange',visibility);};
  },[actorId]);
  async function run(task:(live:()=>boolean)=>Promise<void>){
    if(working.current||!enabled||!getToken()||document.visibilityState!=='visible')return;
    working.current=true;const live=ticket();setBusy(true);setError('');setNotice('');
    try{await task(live);}catch{if(live())setError('Операция не подтверждена. Обновите данные; при загрузке можно повторить неизменённый черновик.');}
    finally{if(live()){working.current=false;setBusy(false);}}
  }
  async function load(live:()=>boolean,page:number){
    const data=await get<unknown>(root+'?offset='+page);if(!live())return;
    const decoded=readIndexList(data,page);if(!decoded)throw Error('invalid_index_list');
    setList(decoded);setOffset(page);
  }
  function open(){
    setOpened(true);void run(live=>load(live,0));
  }
  function change(v:string){setText(v);setPreview(null);retry.current=null;setConfirm(false);}
  async function inspect(id:string){
    await run(async live=>{
      setDetail(null);setReason('');setConfirm(false);
      const data=await get<unknown>(root+'/'+encodeURIComponent(id));if(!live())return;
      const decoded=readIndexDetail(data,id);if(!decoded)throw Error('invalid_index_detail');
      setDetail(decoded);
    });
  }
  async function prepare(){
    const rows=importRows(text);if(!rows)return;
    await run(async live=>{
      setPreview(null);setConfirm(false);
      const data=await post<unknown>(root+'/preview',{rows});if(!live())return;
      const decoded=readIndexPreview(data);if(!decoded||decoded.rows.length!==rows.length)throw Error('invalid_index_preview');
      setPreview(decoded);
    });
  }
  async function save(){
    const rows=importRows(text);if(!rows||!preview||!confirm)return;
    await run(async live=>{
      const pending=retry.current?.text===text&&retry.current?.digest===preview.digest?retry.current:
        {text,digest:preview.digest,requestId:crypto.randomUUID()};
      retry.current=pending;
      const data=await post<unknown>(root,{rows,requestId:pending.requestId,expectedDigest:pending.digest});
      if(!live())return;
      if(!readIndexAck(data,'',pending.digest))throw Error('invalid_index_ack');
      retry.current=null;setPreview(null);setText('');setConfirm(false);
      await load(live,0);if(live())setNotice('Черновик сохранён. Публикация не выполнена.');
    });
  }
  async function decide(action:'publish'|'revoke'){
    if(!detail||!confirm)return;
    const payload=indexDecision(detail,actorId,action,reason);if(!payload)return;
    const old=detail;
    await run(async live=>{
      // Never retry a publication or revocation automatically. Re-read state on uncertainty.
      setConfirm(false);setDetail(null);setReason('');setList(null);
      const data=await post<unknown>(root+'/'+action,payload);if(!live())return;
      if(!readIndexTransition(data,old,action))throw Error('invalid_transition_ack');
      await load(live,0);if(live())setNotice(action==='publish'?'Новая версия индекса опубликована.':'Активная версия отозвана; автоматического восстановления нет.');
    });
  }
  if(!enabled)return null;
  return <section className="card stack">
    <h2>Индекс номеров ЭБУ</h2>
    <p className="note">Отдельно от технических кейсов. Публикуется полный снимок индекса, не заводское заключение о совместимости.</p>
    {!opened?<button className="btn ghost" onClick={open}>Управление индексом</button>:<>
      <button className="btn ghost small" disabled={busy} onClick={()=>{setDetail(null);setConfirm(false);void run(live=>load(live,0));}}>Обновить список</button>
      {list&&<div className="stack">
        <p>Версия состояния: {list.generation} · {list.activeId?'Есть активный снимок':'Активного снимка нет'}</p>
        {list.items.map(i=><button type="button" className="btn ghost" key={i.id} disabled={busy} onClick={()=>void inspect(i.id)}>
          {i.id===list.activeId?'Активный':i.published?'Архив':'Черновик'} · {i.row_count} записей · {i.created_at.slice(0,10)} · {i.id.slice(0,8)}
        </button>)}
        {!list.items.length&&<p className="note">Снимков на этой странице нет.</p>}
        <div className="row"><button className="btn ghost small" disabled={busy||offset===0} onClick={()=>void run(live=>load(live,Math.max(0,offset-50)))}>Назад</button>
        <button className="btn ghost small" disabled={busy||list.nextOffset===null} onClick={()=>void run(live=>load(live,list.nextOffset!))}>Далее</button></div>
      </div>}
      <details className="card"><summary>Загрузка нового снимка (JSON)</summary><div className="stack">
        <p className="note">Вставьте массив метаданных: documentId, manufacturer, partNumber, aliases (массив), revision, sourceLocator, rightsReference, reviewedOn. Не добавляйте VIN, данные клиентов, закрытые документы или токены. До 1000 строк, до 350 000 символов.</p>
        <label className="stack">JSON<textarea className="field" rows={6} maxLength={350000} value={text} disabled={busy} onChange={e=>change(e.target.value)}/></label>
        <button className="btn ghost" disabled={busy||!importRows(text)} onClick={()=>void prepare()}>Предпросмотр на сервере</button>
        {preview&&<div className="stack"><p className="note">Контрольная сумма: {preview.digest}</p><Rows key={preview.digest} rows={preview.rows}/>
          <label><input type="checkbox" checked={confirm&&!detail} disabled={busy||!!detail} onChange={e=>setConfirm(e.target.checked)}/> Сохранить только как черновик</label>
          <button className="btn" disabled={busy||!confirm||!!detail} onClick={()=>void save()}>Сохранить черновик</button>
        </div>}
      </div></details>
      {detail&&<section className="card stack"><h3>Снимок {detail.id.slice(0,8)}</h3>
        <button className="btn ghost small" disabled={busy} onClick={()=>{setDetail(null);setConfirm(false);setReason('');}}>Закрыть</button>
        <p className="note">Контрольная сумма: {detail.digest}</p>
        {detail.rows?<Rows key={detail.digest} rows={detail.rows}/>:<p className="banner warn">Содержимое не прошло проверку или устарело. Публикация запрещена.</p>}
        {detail.events.map(e=><p key={e.generation} className="note">{e.action==='publish'?'Публикация / замена':'Отзыв'} · {e.created_at} · {e.reason}</p>)}
        <label className="stack">Основание решения<textarea className="field" maxLength={500} disabled={busy} value={reason} onChange={e=>{setReason(e.target.value);setConfirm(false);}}/></label>
        <label><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>setConfirm(e.target.checked)}/> Подтверждаю полную проверку и последствия замены или отзыва снимка</label>
        {!independent&&<button className="btn" disabled={busy||!confirm||!indexDecision(detail,actorId,'publish',reason)} onClick={()=>void decide('publish')}>Опубликовать вместо прежнего</button>}
        {independent&&<EcuAdminReviewActions key={detail.id+':'+detail.generation} detail={detail} parentBusy={busy} onChanged={()=>{setDetail(null);setConfirm(false);setReason('');setList(null);void run(live=>load(live,0));}} />}
        <button className="btn ghost" disabled={busy||!confirm||!indexDecision(detail,actorId,'revoke',reason)} onClick={()=>void decide('revoke')}>Отозвать активный индекс</button>
        {!independent&&detail.authorId===actorId&&<p className="note">Собственный черновик публикует другой администратор.</p>}
      </section>}
      {busy&&<p role="status">Выполняется запрос…</p>}
      {error&&<p className="banner warn" role="alert">{error}</p>}
      {notice&&<p role="status">{notice}</p>}
    </>}
  </section>;
}
