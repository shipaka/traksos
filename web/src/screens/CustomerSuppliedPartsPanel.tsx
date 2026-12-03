import {useLayoutEffect,useRef,useState} from 'react';
import {api,getToken,onEvent} from '../api.ts';
import {buildReplace,buildReview,conditions,decisions,decodePartsView,decodePartsReceipt,validPartsId,
  type PartCondition,type PartDecision,type PartRow,type PartsView} from './customerSuppliedPartsView.ts';

type Props={accountId:string;orderId:string;available:boolean;role:'client'|'performer'};
type Draft=Omit<PartRow,'quantity'|'article'>&{quantity:string;article:string};
const toDraft=(p:PartRow):Draft=>({...p,quantity:String(p.quantity),article:p.article??'',photoIds:[...p.photoIds]});
const active=()=>!document.hidden&&navigator.onLine!==false;
const makeId=()=>{if(typeof crypto.randomUUID!=='function')throw Error('Безопасное создание команды недоступно');return crypto.randomUUID();};
/** Mount only in the existing authorized order card with a real server capability. */
export function CustomerSuppliedPartsPanel(p:Props){
  if(p.available!==true||!validPartsId(p.accountId)||!validPartsId(p.orderId))return null;
  return <Bound key={p.accountId+':'+p.orderId+':'+p.role} {...p}/>;
}
function Bound({orderId,role}:Props){
  const token=useRef(getToken());
  const live=useRef(false),revoked=useRef(false);
  const serial=useRef(0),pending=useRef<AbortController|null>(null);
  const [view,setView]=useState<PartsView|null>(null);
  const [draft,setDraft]=useState<Draft[]|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [selected,setSelected]=useState<string|null>(null);
  const [decision,setDecision]=useState<PartDecision>('inspection_required'),[note,setNote]=useState('');
  const path='/api/orders/'+orderId+'/customer-parts';
  const current=()=>live.current&&!revoked.current&&!!token.current&&token.current===getToken()&&active();
  const clear=()=>{
    serial.current++;pending.current?.abort();pending.current=null;
    setView(null);setDraft(null);setSelected(null);setNote('');setBusy(false);setNotice('');
  };
  useLayoutEffect(()=>{
    live.current=true;
    const invalidate=()=>{revoked.current=true;clear();setError('Сеанс изменился. Откройте заявку заново.');};
    const visibility=()=>{clear();setError('Обновите перечень перед продолжением.');};
    const disconnect=()=>{clear();setError('Нет связи. Изменения не отправляются автоматически.');};
    const authEvents=['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'];
    authEvents.forEach(e=>window.addEventListener(e,invalidate));
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('offline',disconnect);window.addEventListener('online',visibility);
    const stop=onEvent((e:any)=>{if(e.orderId===orderId&&e.type==='order')visibility();});
    return ()=>{
      live.current=false;serial.current++;pending.current?.abort();pending.current=null;stop();
      authEvents.forEach(e=>window.removeEventListener(e,invalidate));
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('offline',disconnect);window.removeEventListener('online',visibility);
    };
  },[orderId]);
  async function load(message=''){
    if(!current()||pending.current)return;
    const s=++serial.current,c=new AbortController();pending.current=c;
    setView(null);setDraft(null);setSelected(null);setNote('');setBusy(true);setError('');setNotice('');
    try{
      const data=decodePartsView(await api('GET',path,undefined,{signal:c.signal}));
      if(!current()||serial.current!==s)return;
      if(!data||(role==='performer')!==data.canReview)throw Error('Перечень недоступен');
      setView(data);setNotice(message);
    }catch{if(current()&&serial.current===s)setError('Не удалось получить актуальный перечень. Повторите загрузку.');}
    finally{if(pending.current===c){pending.current=null;if(current()&&serial.current===s)setBusy(false);}}
  }
  async function submit(command:unknown,expected:number){
    if(!current()||pending.current||!view)return;
    const s=++serial.current,c=new AbortController();pending.current=c;
    setView(null);setDraft(null);setSelected(null);setNote('');setBusy(true);setError('');setNotice('');
    let accepted=false;
    try{
      const raw=await api('POST',path,command,{signal:c.signal});
      if(!current()||serial.current!==s)return;
      if(!decodePartsReceipt(raw,expected))throw Error('bad receipt');
      accepted=true;
    }catch{if(current()&&serial.current===s)setError('Результат сохранения не подтверждён. Сначала обновите перечень; не отправляйте изменения повторно вслепую.');}
    finally{if(pending.current===c){pending.current=null;if(current()&&serial.current===s)setBusy(false);}}
    if(accepted&&current()&&serial.current===s)await load('Изменения записаны. Показана актуальная редакция.');
  }
  function save(){
    if(!view||!draft||!current()||pending.current)return;
    try{
      const rows=draft.map(p=>({...p,name:p.name.trim(),article:p.article.trim()||null,quantity:/^[1-9][0-9]{0,4}$/.test(p.quantity)?Number(p.quantity):NaN}));
      void submit(buildReplace(view,makeId(),rows),view.revision);
    }catch{setError('Проверьте название, артикул и целое количество от 1 до 10 000.');}
  }
  function review(){
    if(!view||!selected||!current()||pending.current)return;
    try{void submit(buildReview(view,makeId(),selected,decision,note.trim()||null),view.revision);}
    catch{setError('Проверьте решение и пояснение.');}
  }
  const update=(id:string,patch:Partial<Draft>)=>setDraft(rows=>rows?.map(p=>p.id===id?{...p,...patch}:p)??null);
  function add(){
    if(!draft||draft.length>=50||!current())return;
    try{const id=makeId();setDraft([...draft,{id,name:'',article:'',quantity:'1',condition:'unknown',photoIds:[]}]);}
    catch{setError('Не удалось создать позицию.');}
  }
  if(revoked.current)return null;
  return <section className="card stack" aria-label="Детали и расходники клиента">
    <div className="between"><b>Детали клиента</b><button type="button" className="btn ghost small" disabled={busy||!active()||draft!==null||selected!==null} onClick={()=>{void load();}}>Обновить</button></div>
    <div className="sub">Детали предоставляет клиент. Решение мастера не является гарантией пригодности и не добавляет стоимость в смету.</div>
    {busy&&<div role="status">Загрузка…</div>}
    {error&&<div role="alert">{error}</div>}
    {notice&&<div role="status">{notice}</div>}
    {!view&&!busy&&!error&&<div className="sub">Обновите перечень, чтобы увидеть актуальные данные.</div>}
    {view&&current()&&<>
      <div className="sub">Редакция {view.listRevision} · {view.items.length} поз.</div>
      {view.revision>=500&&<div role="status">Достигнут лимит истории. Изменения недоступны.</div>}
      {!draft&&view.items.length===0&&<div className="sub">Клиент пока не указал детали.</div>}
      {!draft&&view.items.map(p=>{
        const r=view.reviews.find(x=>x.partId===p.id);
        return <div key={p.id} className="stack">
          <b>{p.name} · {p.quantity} шт.</b>
          <div className="sub">{p.article?'Артикул: '+p.article+' · ':''}{conditions[p.condition]} · Фото: {p.photoIds.length}</div>
          <div>{r?decisions[r.decision]:'Не проверено'}</div>{r?.note&&<div>{r.note}</div>}
          {view.canReview&&view.revision<500&&selected!==p.id&&<button type="button" className="btn ghost small" disabled={selected!==null} onClick={()=>{setSelected(p.id);setDecision(r?.decision??'inspection_required');setNote(r?.note??'');setError('');}}>Оценить применимость</button>}
          {selected===p.id&&<div className="stack">
            <label>Решение<select value={decision} onChange={e=>setDecision(e.target.value as PartDecision)}>
              {Object.entries(decisions).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
            <label>Пояснение<textarea maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
            <button type="button" className="btn" onClick={review}>Сохранить решение</button>
            <button type="button" className="btn ghost" onClick={()=>{setSelected(null);setNote('');}}>Отмена</button>
          </div>}
        </div>;
      })}
      {view.canReplace&&view.revision<500&&!draft&&<button type="button" className="btn" onClick={()=>{setDraft(view.items.map(toDraft));setError('');}}>Редактировать перечень</button>}
      {draft&&<div className="stack">
        <div className="sub">При сохранении предыдущие решения мастера будут сброшены. Изменения не сохраняются при закрытии заявки или потере связи.</div>
        {draft.map((p,i)=><div className="stack" key={p.id}>
          <b>Позиция {i+1}</b>
          <label>Название<input value={p.name} maxLength={200} onChange={e=>update(p.id,{name:e.target.value})}/></label>
          <label>Артикул<input value={p.article} maxLength={100} onChange={e=>update(p.id,{article:e.target.value})}/></label>
          <label>Количество, шт.<input inputMode="numeric" maxLength={5} value={p.quantity} onChange={e=>update(p.id,{quantity:e.target.value})}/></label>
          <label>Состояние<select value={p.condition} onChange={e=>update(p.id,{condition:e.target.value as PartCondition})}>
            {Object.entries(conditions).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
          <div className="sub">Прикреплённых фото: {p.photoIds.length}. Новая загрузка пока недоступна.</div>
          <button type="button" className="btn ghost small" onClick={()=>setDraft(draft.filter(r=>r.id!==p.id))}>Удалить позицию из перечня</button>
        </div>)}
        <button type="button" className="btn ghost" disabled={draft.length>=50} onClick={add}>Добавить деталь</button>
        <button type="button" className="btn" onClick={save}>Сохранить перечень</button>
        <button type="button" className="btn ghost" onClick={()=>{setDraft(null);setError('');}}>Отмена</button>
      </div>}
    </>}
  </section>;
}
