import {useEffect,useRef,useState} from 'react';
import {get,post,getToken,authedImage,ApiError} from '../api.ts';
import {useMe} from '../ui.tsx';
import {safeJpeg} from './orderPhotos.tsx';
import {OdometerDraftStore,type DraftScope} from '../fleetOdometerDraft.ts';
import {odometerPath,odometerScope,decodeOdometerCapability,decodeOdometerRows,decodeOdometerAck,
  makeOdometerSubmission,parseOdometerValue,odometerLocalTime,parseOdometerLocalTime,
  type OdometerCapability,type OdometerRow,type OdometerSubmission,type OdometerUnit,
  type OdometerContinuity,type OdometerDecision} from './fleetOdometerView.ts';

const message=(e:unknown)=>e instanceof ApiError?e.message:'Не удалось выполнить действие. Повторите запрос.';
const unitLabel=(u:OdometerUnit)=>u==='km'?'км':'миль';
const fmt=(s:string)=>new Date(s).toLocaleString('ru-RU');
const denied=(e:unknown)=>e instanceof ApiError&&[401,403,404].includes(e.status);
export function FleetOdometerPanel({vehicleId}:{vehicleId:string}){
  const {me,mode}=useMe();
  const owner=!!me&&me.owner_id===null&&me.roles.includes('client')&&!me.roles.includes('driver');
  const driver=!!me&&me.owner_id!==null&&me.roles.includes('driver');
  if(mode!=='client'||!me||(!owner&&!driver)||!getToken())return null;
  const path=odometerPath(vehicleId),key=odometerScope(me.id,me.owner_id??me.id,vehicleId,me.roles);
  if(!path||!key)return null;
  return <OdometerSession key={key} path={path} owner={owner} sessionKey={key} vehicleId={vehicleId}
    draftScope={{actorId:me.id,ownerId:me.owner_id??me.id,vehicleId}}/>;
}
function OdometerSession(p:{path:string;owner:boolean;sessionKey:string;vehicleId:string;draftScope:DraftScope}){
  const {me,mode}=useMe();
  const token=useRef(getToken()),live=useRef(false),invalid=useRef(false),generation=useRef(0),locked=useRef(false);
  const scope=useRef(false);
  scope.current=mode==='client'&&!!me&&odometerScope(me.id,me.owner_id??me.id,p.vehicleId,me.roles)===p.sessionKey;
  const [cap,setCap]=useState<OdometerCapability|null>(null);
  const [ready,setReady]=useState(false),readyRef=useRef(false),[visible,setVisible]=useState(document.visibilityState!=='hidden');
  const [preparing,setPreparing]=useState(false),captureEpoch=useRef(0),captureBusy=useRef(false);
  const [saved,setSaved]=useState(false);
  const store=()=>new OdometerDraftStore(localStorage,getToken);
  const readiness=(v:boolean)=>{readyRef.current=v;setReady(v);};
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [rows,setRows]=useState<OdometerRow[]|null>(null);
  const [value,setValue]=useState(''),[unit,setUnit]=useState<OdometerUnit>('km');
  const [at,setAt]=useState(''),[photo,setPhoto]=useState(''),[draft,setDraft]=useState<OdometerSubmission|null>(null);
  const [selected,setSelected]=useState<string|null>(null);
  const [image,setImage]=useState(''),imageRef=useRef(''),input=useRef<HTMLInputElement>(null);
  const [reviewValue,setReviewValue]=useState(''),[reviewUnit,setReviewUnit]=useState<OdometerUnit>('km');
  const [continuity,setContinuity]=useState<OdometerContinuity|''>(''),[note,setNote]=useState('');
  const sessionCurrent=()=>live.current&&!invalid.current&&scope.current&&!!token.current&&getToken()===token.current;
  const foreground=(g?:number)=>sessionCurrent()&&document.visibilityState!=='hidden'&&(g===undefined||g===generation.current);
  const current=(g?:number)=>foreground(g)&&readyRef.current;
  const releaseImage=()=>{if(imageRef.current)URL.revokeObjectURL(imageRef.current);imageRef.current='';setImage('');};
  const clearPrivate=()=>{
    generation.current++;captureEpoch.current++;captureBusy.current=false;setPreparing(false);locked.current=false;setBusy(false);
    readiness(false);setCap(null);setOpen(false);setRows(null);setSaved(false);
    setValue('');setAt('');setPhoto('');setDraft(null);setSelected(null);setReviewValue('');setContinuity('');setNote('');
    setError('');setNotice('');releaseImage();if(input.current)input.current.value='';
  };
  const check=async()=>{
    const g=++generation.current;readiness(false);
    if(!foreground(g))return;
    try{
      const raw=await get<unknown>(p.path+'/capability');
      if(!foreground(g))return;
      const next=decodeOdometerCapability(raw,p.owner);
      if(!next?.submit){clearPrivate();return;}
      setCap(next);readiness(true);
    }catch(e){if(foreground(g)){
      if(denied(e))clearPrivate();
      else setError('Нет связи. Сохраните подготовленное показание и повторите проверку доступа при подключении.');
    }}
  };
  useEffect(()=>{
    live.current=true;
    const hide=()=>{invalid.current=true;clearPrivate();};
    const visibility=()=>{
      const shown=document.visibilityState==='visible';setVisible(shown);
      // Android system camera temporarily hides WebView. Keep the mounted file
      // input and unsent form; never keep displaying private review history.
      generation.current++;locked.current=false;setBusy(false);readiness(false);
      setRows(null);setSelected(null);releaseImage();setNote('');setReviewValue('');setContinuity('');
      if(shown)void check();
    };
    const online=()=>{if(sessionCurrent()&&document.visibilityState==='visible')void check();};
    window.addEventListener('online',online);
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    document.addEventListener('visibilitychange',visibility);void check();
    return()=>{live.current=false;generation.current++;captureEpoch.current++;locked.current=false;
      window.removeEventListener('online',online);
      window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);
      document.removeEventListener('visibilitychange',visibility);if(imageRef.current)URL.revokeObjectURL(imageRef.current);};
  },[]);
  const run=async(fn:(g:number)=>Promise<void>,requireAccess=true)=>{
    if(!(requireAccess?current():foreground())||locked.current||captureBusy.current)return;
    const g=generation.current;locked.current=true;setBusy(true);setError('');setNotice('');
    try{await fn(g);}
    catch(e){if(foreground(g)){if(denied(e)){clearPrivate();void check();}else setError(message(e));}}
    finally{if(foreground(g)){locked.current=false;setBusy(false);}}
  };
  const refresh=async(g:number)=>{
    if(!p.owner||!current(g))return;
    setRows(null);setSelected(null);releaseImage();
    const raw=await get<unknown>(p.path+'?limit=100');
    if(!current(g))return;
    const decoded=decodeOdometerRows(raw);if(!decoded)throw Error('invalid_odometer_rows');
    setRows(decoded);
  };
  const choose=async(file?:File)=>{
    if(!file||draft||!sessionCurrent()||captureBusy.current||locked.current)return;
    const g=++captureEpoch.current;captureBusy.current=true;setPreparing(true);setError('');setPhoto('');setAt('');
    const captureAt=odometerLocalTime(new Date());
    // File chooser can complete before the WebView visibility callback.
    // Encoding may finish while hidden, but upload is never dispatched there.
    try{const encoded=await safeJpeg(file);
      if(sessionCurrent()&&g===captureEpoch.current){setPhoto(encoded);setAt(captureAt);}
    }catch(e){if(sessionCurrent()&&g===captureEpoch.current)setError(message(e));}
    finally{if(sessionCurrent()&&g===captureEpoch.current){captureBusy.current=false;setPreparing(false);}}
  };
  const buildPayload=()=>{
    if(draft)return draft;
    const observedAt=parseOdometerLocalTime(at);
    if(!observedAt||!globalThis.crypto?.randomUUID)return null;
    return makeOdometerSubmission(globalThis.crypto.randomUUID(),observedAt,value,unit,photo);
  };
  const saveOffline=()=>void run(async g=>{
    const payload=buildPayload();if(!payload){setError('Проверьте показание, дату и фото');return;}
    setDraft(payload);
    await store().save(p.draftScope,payload);
    if(foreground(g)){setSaved(true);setNotice('Подготовлено к отправке. Повторите вручную после подключения.');}
  },false);
  const restore=async(g:number)=>{
    if(!foreground(g))return;
    try{const stored=await store().read(p.draftScope);
      if(!foreground(g)||!stored)return;
      const data=stored.payload;setDraft(data);setSaved(true);setPhoto(data.photo);setValue(String(data.value));
      setUnit(data.unit);setAt(odometerLocalTime(new Date(data.observedAt)));
      setNotice('Найдена сохранённая отправка. Проверьте её перед повтором.');
    }catch{if(foreground(g))setError('Не удалось открыть сохранённую отправку');}
  };
  const discard=()=>void run(async g=>{
    if(draft)await store().remove(p.draftScope,draft.requestKey);
    if(!foreground(g))return;
    setSaved(false);setDraft(null);setPhoto('');setValue('');setAt('');if(input.current)input.current.value='';
  },false);
  const send=()=>void run(async g=>{
    if(!cap?.submit)return;
    const payload=buildPayload();
    if(!payload){setError('Укажите целое значение пробега, дату и фотографию');return;}
    setDraft(payload);
    // A cached capability is not authorization to replay a private write.
    const grant=decodeOdometerCapability(await get<unknown>(p.path+'/capability'),p.owner);
    if(!current(g))return;
    if(!grant?.submit){clearPrivate();return;}
    const result=await post<unknown>(p.path,payload);
    if(!current(g))return;
    if(!decodeOdometerAck(result))throw Error('invalid_odometer_ack');
    // Remove only this exact acknowledgement, never another car's payload.
    try{await store().remove(p.draftScope,payload.requestKey);}catch{/* confirmed server response remains authoritative */}
    if(!current(g))return;
    setSaved(false);setDraft(null);setPhoto('');setValue('');setAt('');if(input.current)input.current.value='';
    if(cap.review)await refresh(g);
    if(current(g))setNotice('Показание отправлено. Требуется проверка владельцем.');
  });
  const inspect=(row:OdometerRow)=>void run(async g=>{
    if(!cap?.review)return;
    releaseImage();setSelected(null);setReviewValue(String(row.input_value));setReviewUnit(row.input_unit);setContinuity('');setNote('');
    const url=await authedImage(p.path+'/'+row.id+'/photo',{allowedMimeTypes:['image/jpeg','image/png','image/webp']});
    if(!current(g)){URL.revokeObjectURL(url);return;}
    imageRef.current=url;setImage(url);setSelected(row.id);
  });
  const decide=(row:OdometerRow,confirm:boolean)=>void run(async g=>{
    if(!cap?.review||selected!==row.id||!image||row.status!=='pending')return;
    const text=note.trim(),v=parseOdometerValue(reviewValue);
    if(!text||text.length>500||confirm&&(v===null||!continuity)){setError('Укажите решение, значение и комментарий');return;}
    const body:OdometerDecision=confirm?{action:'confirm',value:v!,unit:reviewUnit,continuity:continuity as OdometerContinuity,note:text}:{action:'reject',note:text};
    const raw=await post<unknown>(p.path+'/'+row.id+'/review',body);
    if(!current(g))return;
    if(!decodeOdometerAck(raw,row.id,confirm?'confirmed':'rejected'))throw Error('invalid_review_ack');
    await refresh(g);if(current(g))setNotice(confirm?'Пробег подтверждён':'Показание отклонено');
  });
  const toggle=()=>{
    if(!foreground()||busy||preparing)return;
    if(open){clearPrivate();void check();return;}
    if(!readyRef.current)return;
    setOpen(true);void run(async g=>{await restore(g);if(cap?.review)await refresh(g);});
  };
  if(!sessionCurrent()||!cap?.submit)return null;
  return <div className="stack" style={visible?undefined:{display:'none'}}>
    <button className="linkrow" type="button" aria-expanded={open} disabled={busy||preparing||(!ready&&!open)} onClick={toggle}>
      <span><b>Пробег</b><small>Показания по фото панели приборов</small></span><span aria-hidden="true">{open?'˄':'˅'}</span>
    </button>
    {open&&<section className="stack" aria-label="Учёт пробега">
      <span className="note">Снимите панель приборов. Отправка не подтверждает пробег; владелец проверяет снимок.</span>
      {!ready&&<><span className="note" role="status">Доступ не подтверждён. Отправка и просмотр истории недоступны.</span>
        <button type="button" className="btn ghost small" disabled={busy||preparing} onClick={()=>void check()}>Проверить подключение и доступ</button></>}
      <label>Показание<input className="field" inputMode="numeric" value={value} disabled={busy||preparing||!!draft} onChange={e=>setValue(e.target.value)}/></label>
      <label>Единицы<select className="field" value={unit} disabled={busy||preparing||!!draft} onChange={e=>setUnit(e.target.value as OdometerUnit)}>
        <option value="km">Километры</option><option value="mi">Мили</option></select></label>
      <label>Фото панели<input className="field" ref={input} type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
        disabled={busy||preparing||!!draft} onChange={e=>{void choose(e.target.files?.[0]);}}/></label>
      {photo&&<img src={photo} alt="Подготовленный снимок панели" style={{maxWidth:'100%',maxHeight:280,objectFit:'contain'}}/>}
      <label>Дата и время снимка (местное время устройства)<input className="field" type="datetime-local" step="1" value={at}
        disabled={busy||preparing||!!draft} onChange={e=>setAt(e.target.value)}/></label>
      <button className="btn small" type="button" disabled={!ready||busy||preparing||(!draft&&(!photo||!at||parseOdometerValue(value)===null))} onClick={send}>
        {draft?'Повторить отправку':'Отправить на проверку'}</button>
      <button className="btn ghost small" type="button" disabled={busy||preparing||saved||(!draft&&(!photo||!at||parseOdometerValue(value)===null))} onClick={saveOffline}>Сохранить для отправки без связи</button>
      {draft&&<><span className="note">{saved?'Зашифрованная отправка сохранена на устройстве до 48 часов, в пределах текущей сессии.':'Повтор использует тот же запрос; без сохранения черновик останется только в памяти.'} Автоматической отправки нет.</span>
        <button className="btn ghost small" type="button" disabled={busy||preparing} onClick={discard}>Очистить черновик</button></>}
      {ready&&cap.review&&<div className="stack">
        <b>Проверка показаний</b>
        <button className="btn ghost small" type="button" disabled={busy} onClick={()=>void run(refresh)}>Обновить список</button>
        {rows?.length===0&&<span className="note">Записей пока нет.</span>}
        {rows?.map(row=><div key={row.id} className="stack">
          <span>{fmt(row.observed_at)} · {row.input_value.toLocaleString('ru-RU')} {unitLabel(row.input_unit)}</span>
          <b>{row.status==='pending'?'Ожидает проверки':row.status==='rejected'?'Отклонено':'Подтверждено: '+row.confirmed_km?.toLocaleString('ru-RU')+' км'}</b>
          {row.review_note&&<span className="note">{row.review_note}</span>}
          <button type="button" className="btn ghost small" disabled={busy} onClick={()=>inspect(row)}>Посмотреть фото</button>
          {selected===row.id&&image&&<>
            <img src={image} alt="Фото панели приборов" style={{maxWidth:'100%',maxHeight:360,objectFit:'contain'}}/>
            <button type="button" className="btn ghost small" disabled={busy} onClick={()=>{releaseImage();setSelected(null);}}>Закрыть фото</button>
            {row.status==='pending'&&<>
              <label>Проверенное показание<input className="field" inputMode="numeric" value={reviewValue} disabled={busy} onChange={e=>setReviewValue(e.target.value)}/></label>
              <select aria-label="Единицы проверенного показания" className="field" disabled={busy} value={reviewUnit} onChange={e=>setReviewUnit(e.target.value as OdometerUnit)}>
                <option value="km">Километры</option><option value="mi">Мили</option></select>
              <label>Непрерывность одометра<select className="field" value={continuity} disabled={busy} onChange={e=>setContinuity(e.target.value as OdometerContinuity|'')}>
                <option value="">Выберите после проверки</option><option value="baseline">Первое подтверждение</option>
                <option value="continuous">Продолжение предыдущего пробега</option><option value="reset">Замена или сброс одометра</option></select></label>
              <label>Комментарий<textarea className="field" maxLength={500} value={note} disabled={busy} onChange={e=>setNote(e.target.value)}/></label>
              <button type="button" className="btn small" disabled={busy||!note.trim()||!continuity||parseOdometerValue(reviewValue)===null} onClick={()=>decide(row,true)}>Подтвердить</button>
              <button type="button" className="btn ghost small" disabled={busy||!note.trim()} onClick={()=>decide(row,false)}>Отклонить</button>
            </>}
          </>}
        </div>)}
        {rows?.length===100&&<span className="note">Показано до 100 последних записей; это не полный архив.</span>}
      </div>}
      {(busy||preparing)&&<span role="status">Обработка…</span>}
      {error&&<span role="alert">{error}</span>}
      {notice&&<span role="status">{notice}</span>}
    </section>}
  </div>;
}
