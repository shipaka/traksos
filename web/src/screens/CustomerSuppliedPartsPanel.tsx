import {useLayoutEffect,useRef,useState} from 'react';
import {api,compressImage,getToken,onEvent} from '../api.ts';
import {attachPhotoReceipt,buildPhotoAttempt,canAttachPhoto,currentPhotoAttempt,decodePhotoReceipt,photoUploadPath,PHOTO_MAX_SOURCE,type PartsPhotoAttempt} from './customerSuppliedPartsPhotoView.ts';
import {CustomerSuppliedPartsPhotoViewer} from './CustomerSuppliedPartsPhotoViewer.tsx';
import './customerSuppliedPartsPhotos.css';
import {buildReplace,buildReview,conditions,decisions,decodePartsView,decodePartsReceipt,validPartsId,
  type PartCondition,type PartDecision,type PartRow,type PartsView} from './customerSuppliedPartsView.ts';

type Props={accountId:string;orderId:string;available:boolean;photosAvailable?:boolean;role:'client'|'performer'};
type Draft=Omit<PartRow,'quantity'|'article'>&{quantity:string;article:string};
const toDraft=(p:PartRow):Draft=>({...p,quantity:String(p.quantity),article:p.article??'',photoIds:[...p.photoIds]});
const active=()=>!document.hidden&&navigator.onLine!==false;
const makeId=()=>{if(typeof crypto.randomUUID!=='function')throw Error('Безопасное создание команды недоступно');return crypto.randomUUID();};
/** Mount only in the existing authorized order card with a real server capability. */
export function CustomerSuppliedPartsPanel(p:Props){
  if(p.available!==true||!validPartsId(p.accountId)||!validPartsId(p.orderId))return null;
  return <Bound key={p.accountId+':'+p.orderId+':'+p.role+':'+(p.photosAvailable===true?'photos':'text')} {...p}/>;
}
function Bound({orderId,role,photosAvailable=false}:Props){
  const token=useRef(getToken());
  const live=useRef(false),revoked=useRef(false);
  const serial=useRef(0),pending=useRef<AbortController|null>(null);
  const [view,setView]=useState<PartsView|null>(null);
  const [draft,setDraft]=useState<Draft[]|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [selected,setSelected]=useState<string|null>(null);
  const [decision,setDecision]=useState<PartDecision>('inspection_required'),[note,setNote]=useState('');
  const [photoAttempt,setPhotoAttempt]=useState<PartsPhotoAttempt|null>(null);
  const [photoId,setPhotoId]=useState<string|null>(null);
  const [photoBusy,setPhotoBusy]=useState(false);
  const path='/api/orders/'+orderId+'/customer-parts';
  const current=()=>live.current&&!revoked.current&&!!token.current&&token.current===getToken()&&active();
  const clear=()=>{
    serial.current++;pending.current?.abort();pending.current=null;
    setView(null);setDraft(null);setSelected(null);setNote('');setBusy(false);setNotice('');
    setPhotoAttempt(null);setPhotoId(null);setPhotoBusy(false);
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
    setPhotoAttempt(null);setPhotoId(null);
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
    setPhotoAttempt(null);setPhotoId(null);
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
    if(!view||!draft||!current()||pending.current||photoAttempt)return;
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
  async function sendPhoto(partId:string,file?:File,retry?:PartsPhotoAttempt){
    if(photosAvailable!==true||!view||!draft||!current()||pending.current||
      !canAttachPhoto(view,draft,partId)||(!retry&&photoAttempt))return;
    if(retry&&(!currentPhotoAttempt(retry,view,draft)||retry.partId!==partId||retry!==photoAttempt))return;
    if(!retry&&(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<1000||file.size>PHOTO_MAX_SOURCE)){
      setError('Выберите JPEG, PNG или WebP размером до 8 МБ.');return;
    }
    const s=++serial.current,c=new AbortController();pending.current=c;
    setPhotoId(null);setPhotoBusy(true);setError('');setNotice('');
    const valid=()=>current()&&serial.current===s&&pending.current===c&&!c.signal.aborted;
    let attempt=retry;
    try{
      if(!attempt){
        const dataUrl=await compressImage(file!,1600,.82);
        if(!valid())return;
        attempt=buildPhotoAttempt(view,draft,partId,makeId(),dataUrl);
      }
      if(!valid()||!currentPhotoAttempt(attempt,view,draft))return;
      // Preserve exact request ID and compressed bytes only in this mounted draft.
      // No automatic resend, storage or recreation of the request on lost ACK.
      setPhotoAttempt(attempt);
      const receipt=decodePhotoReceipt(await api('POST',photoUploadPath(orderId),attempt.command,{signal:c.signal}));
      if(!valid())return;
      if(!receipt)throw Error('invalid photo receipt');
      setDraft(attachPhotoReceipt(draft,partId,receipt.id));
      setPhotoAttempt(null);
      setNotice('Фото загружено. Сохраните перечень, чтобы мастер мог его увидеть.');
    }catch{
      if(valid())setError(attempt?'Загрузка не подтверждена. Можно повторить ту же команду или отказаться от неё.':'Не удалось подготовить фотографию.');
    }finally{
      if(pending.current===c){pending.current=null;if(current()&&serial.current===s)setPhotoBusy(false);}
    }
  }
  const update=(id:string,patch:Partial<Draft>)=>{
    if(pending.current||photoAttempt)return;
    setDraft(rows=>rows?.map(p=>p.id===id?{...p,...patch}:p)??null);
  };
  function add(){
    if(!draft||draft.length>=50||!current()||pending.current||photoAttempt)return;
    try{const id=makeId();setDraft([...draft,{id,name:'',article:'',quantity:'1',condition:'unknown',photoIds:[]}]);}
    catch{setError('Не удалось создать позицию.');}
  }
  if(revoked.current)return null;
  return <section className="card stack" aria-label="Детали и расходники клиента">
    <div className="between"><b>Детали клиента</b><button type="button" className="btn ghost small" disabled={busy||photoBusy||!active()||draft!==null||selected!==null} onClick={()=>{void load();}}>Обновить</button></div>
    <div className="sub">Детали предоставляет клиент. Решение мастера не является гарантией пригодности и не добавляет стоимость в смету.</div>
    {busy&&<div role="status">Загрузка…</div>}
    {photoBusy&&<div role="status">Подготовка и загрузка фотографии…</div>}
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
          {photosAvailable===true&&p.photoIds.length>0&&<div className="customer-parts-photo-actions">
            {p.photoIds.map((id,i)=><button type="button" className="btn ghost small" key={id} disabled={selected!==null||photoId===id}
              onClick={()=>setPhotoId(id)}>Фото {i+1}</button>)}
          </div>}
          <div>{r?decisions[r.decision]:'Не проверено'}</div>{r?.note&&<div>{r.note}</div>}
          {view.canReview&&view.revision<500&&selected!==p.id&&<button type="button" className="btn ghost small" disabled={selected!==null} onClick={()=>{setPhotoId(null);setSelected(p.id);setDecision(r?.decision??'inspection_required');setNote(r?.note??'');setError('');}}>Оценить применимость</button>}
          {selected===p.id&&<div className="stack">
            <label>Решение<select value={decision} onChange={e=>setDecision(e.target.value as PartDecision)}>
              {Object.entries(decisions).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
            <label>Пояснение<textarea maxLength={500} value={note} onChange={e=>setNote(e.target.value)}/></label>
            <button type="button" className="btn" onClick={review}>Сохранить решение</button>
            <button type="button" className="btn ghost" onClick={()=>{setSelected(null);setNote('');}}>Отмена</button>
          </div>}
        </div>;
      })}
      {photosAvailable===true&&!draft&&photoId&&view.items.some(p=>p.photoIds.includes(photoId))&&
        <CustomerSuppliedPartsPhotoViewer key={view.scopeEpoch+':'+view.revision+':'+photoId} orderId={orderId} view={view} photoId={photoId}
          isCurrent={current} onClose={()=>setPhotoId(null)}/>}
      {view.canReplace&&view.revision<500&&!draft&&<button type="button" className="btn" onClick={()=>{setPhotoId(null);setDraft(view.items.map(toDraft));setError('');}}>Редактировать перечень</button>}
      {draft&&<div className="stack">
        <div className="sub">При сохранении предыдущие решения мастера будут сброшены. Изменения не сохраняются при закрытии заявки или потере связи.</div>
        <fieldset className="customer-parts-photo-fields stack" disabled={photoBusy||photoAttempt!==null}>
        {draft.map((p,i)=><div className="stack" key={p.id}>
          <b>Позиция {i+1}</b>
          <label>Название<input value={p.name} maxLength={200} onChange={e=>update(p.id,{name:e.target.value})}/></label>
          <label>Артикул<input value={p.article} maxLength={100} onChange={e=>update(p.id,{article:e.target.value})}/></label>
          <label>Количество, шт.<input inputMode="numeric" maxLength={5} value={p.quantity} onChange={e=>update(p.id,{quantity:e.target.value})}/></label>
          <label>Состояние<select value={p.condition} onChange={e=>update(p.id,{condition:e.target.value as PartCondition})}>
            {Object.entries(conditions).map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
          <div className="sub">Фото в перечне: {p.photoIds.length} из 5.</div>
          {photosAvailable===true?<div className="customer-parts-photo-actions">
            {p.photoIds.map((id,j)=><button type="button" className="btn ghost small" key={id}
              onClick={()=>update(p.id,{photoIds:p.photoIds.filter(v=>v!==id)})}>Убрать фото {j+1}</button>)}
            {p.photoIds.length<5&&<label className="customer-parts-photo-picker btn ghost small">
              Выбрать и загрузить фото
              <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={'Выбрать фото позиции '+(i+1)}
                onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void sendPhoto(p.id,file);}}/>
            </label>}
          </div>:<div className="sub">Загрузка фотографий пока недоступна.</div>}
          <button type="button" className="btn ghost small" onClick={()=>setDraft(draft.filter(r=>r.id!==p.id))}>Удалить позицию из перечня</button>
        </div>)}
        <button type="button" className="btn ghost" disabled={draft.length>=50} onClick={add}>Добавить деталь</button>
        <button type="button" className="btn" onClick={save}>Сохранить перечень</button>
        <button type="button" className="btn ghost" onClick={()=>{setDraft(null);setError('');setNotice('');}}>Отмена</button>
        </fieldset>
        {photoAttempt&&!photoBusy&&<div className="stack">
          <div className="sub">Повтор использует ту же фотографию и идентификатор команды. Отказ не удаляет возможный серверный черновик.</div>
          <button type="button" className="btn ghost" onClick={()=>{void sendPhoto(photoAttempt.partId,undefined,photoAttempt);}}>Повторить ту же загрузку</button>
          <button type="button" className="btn ghost" onClick={()=>{setPhotoAttempt(null);setError('');setNotice('Фото не добавлено в перечень.');}}>Отказаться от загрузки</button>
        </div>}
      </div>}
    </>}
  </section>;
}
