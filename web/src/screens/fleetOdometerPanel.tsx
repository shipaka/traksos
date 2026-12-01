import {useEffect,useRef,useState} from 'react';
import {get,post,getToken,authedImage,ApiError} from '../api.ts';
import {useMe} from '../ui.tsx';
import {safeJpeg} from './orderPhotos.tsx';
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
  return <OdometerSession key={key} path={path} owner={owner} sessionKey={key} vehicleId={vehicleId}/>;
}
function OdometerSession(p:{path:string;owner:boolean;sessionKey:string;vehicleId:string}){
  const {me,mode}=useMe();
  const token=useRef(getToken()),live=useRef(false),invalid=useRef(false),generation=useRef(0),locked=useRef(false);
  const scope=useRef(false);
  scope.current=mode==='client'&&!!me&&odometerScope(me.id,me.owner_id??me.id,p.vehicleId,me.roles)===p.sessionKey;
  const [cap,setCap]=useState<OdometerCapability|null>(null);
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [rows,setRows]=useState<OdometerRow[]|null>(null);
  const [value,setValue]=useState(''),[unit,setUnit]=useState<OdometerUnit>('km');
  const [at,setAt]=useState(''),[photo,setPhoto]=useState(''),[draft,setDraft]=useState<OdometerSubmission|null>(null);
  const [selected,setSelected]=useState<string|null>(null);
  const [image,setImage]=useState(''),imageRef=useRef(''),input=useRef<HTMLInputElement>(null);
  const [reviewValue,setReviewValue]=useState(''),[reviewUnit,setReviewUnit]=useState<OdometerUnit>('km');
  const [continuity,setContinuity]=useState<OdometerContinuity|''>(''),[note,setNote]=useState('');
  const current=(g?:number)=>live.current&&!invalid.current&&scope.current&&!!token.current&&
    getToken()===token.current&&document.visibilityState!=='hidden'&&(g===undefined||g===generation.current);
  const releaseImage=()=>{if(imageRef.current)URL.revokeObjectURL(imageRef.current);imageRef.current='';setImage('');};
  const clearPrivate=()=>{
    generation.current++;locked.current=false;setBusy(false);setCap(null);setOpen(false);setRows(null);
    setValue('');setAt('');setPhoto('');setDraft(null);setSelected(null);setReviewValue('');setContinuity('');setNote('');
    setError('');setNotice('');releaseImage();if(input.current)input.current.value='';
  };
  const check=async()=>{
    const g=++generation.current;setCap(null);
    if(!current(g))return;
    try{const raw=await get<unknown>(p.path+'/capability');
      if(current(g))setCap(decodeOdometerCapability(raw,p.owner));
    }catch{if(current(g))setCap(null);}
  };
  useEffect(()=>{
    live.current=true;
    const hide=()=>{invalid.current=true;clearPrivate();};
    const visibility=()=>{clearPrivate();if(document.visibilityState==='visible')void check();};
    window.addEventListener('traksos-auth-external-change',hide);window.addEventListener('traksos-auth-expired',hide);
    document.addEventListener('visibilitychange',visibility);void check();
    return()=>{live.current=false;generation.current++;locked.current=false;
      window.removeEventListener('traksos-auth-external-change',hide);window.removeEventListener('traksos-auth-expired',hide);
      document.removeEventListener('visibilitychange',visibility);if(imageRef.current)URL.revokeObjectURL(imageRef.current);};
  },[]);
  const run=async(fn:(g:number)=>Promise<void>)=>{
    if(!current()||locked.current)return;
    const g=generation.current;locked.current=true;setBusy(true);setError('');setNotice('');
    try{await fn(g);}
    catch(e){if(current(g)){if(denied(e)){clearPrivate();void check();}else setError(message(e));}}
    finally{if(current(g)){locked.current=false;setBusy(false);}}
  };
  const refresh=async(g:number)=>{
    if(!p.owner||!current(g))return;
    setRows(null);setSelected(null);releaseImage();
    const raw=await get<unknown>(p.path+'?limit=100');
    if(!current(g))return;
    const decoded=decodeOdometerRows(raw);if(!decoded)throw Error('invalid_odometer_rows');
    setRows(decoded);
  };
  const choose=(file?:File)=>void run(async g=>{
    if(!file||draft)return;
    setPhoto('');setAt('');
    const captureAt=odometerLocalTime(new Date());
    const encoded=await safeJpeg(file);
    if(!current(g))return;
    setPhoto(encoded);setAt(captureAt);
  });
  const send=()=>void run(async g=>{
    if(!cap?.submit)return;
    let payload=draft;
    if(!payload){
      const observedAt=parseOdometerLocalTime(at);
      if(!observedAt||!globalThis.crypto?.randomUUID){setError('Проверьте дату и время снимка');return;}
      payload=makeOdometerSubmission(globalThis.crypto.randomUUID(),observedAt,value,unit,photo);
      if(!payload){setError('Укажите целое значение пробега и приложите фотографию');return;}
      setDraft(payload);
    }
    if(!current(g))return;
    const result=await post<unknown>(p.path,payload);
    if(!current(g))return;
    if(!decodeOdometerAck(result))throw Error('invalid_odometer_ack');
    setDraft(null);setPhoto('');setValue('');setAt('');if(input.current)input.current.value='';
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
    if(!current()||busy)return;
    if(open){clearPrivate();void check();return;}
    setOpen(true);if(cap?.review)void run(refresh);
  };
  if(!current()||!cap?.submit)return null;
  return <div className="stack">
    <button className="linkrow" type="button" aria-expanded={open} disabled={busy} onClick={toggle}>
      <span><b>Пробег</b><small>Показания по фото панели приборов</small></span><span aria-hidden="true">{open?'˄':'˅'}</span>
    </button>
    {open&&<section className="stack" aria-label="Учёт пробега">
      <span className="note">Снимите панель приборов. Отправка не подтверждает пробег; владелец проверяет снимок.</span>
      <label>Показание<input className="field" inputMode="numeric" value={value} disabled={busy||!!draft} onChange={e=>setValue(e.target.value)}/></label>
      <label>Единицы<select className="field" value={unit} disabled={busy||!!draft} onChange={e=>setUnit(e.target.value as OdometerUnit)}>
        <option value="km">Километры</option><option value="mi">Мили</option></select></label>
      <label>Фото панели<input className="field" ref={input} type="file" accept="image/jpeg,image/png,image/webp" capture="environment"
        disabled={busy||!!draft} onChange={e=>choose(e.target.files?.[0])}/></label>
      {photo&&<img src={photo} alt="Подготовленный снимок панели" style={{maxWidth:'100%',maxHeight:280,objectFit:'contain'}}/>}
      <label>Дата и время снимка (местное время устройства)<input className="field" type="datetime-local" step="1" value={at}
        disabled={busy||!!draft} onChange={e=>setAt(e.target.value)}/></label>
      <button className="btn small" type="button" disabled={busy||(!draft&&(!photo||!at||parseOdometerValue(value)===null))} onClick={send}>
        {draft?'Повторить отправку':'Отправить на проверку'}</button>
      {draft&&<><span className="note">При неопределённом результате повторяется тот же запрос. Черновик хранится только до закрытия раздела или смены сессии.</span>
        <button className="btn ghost small" type="button" disabled={busy} onClick={()=>{setDraft(null);setPhoto('');setValue('');setAt('');if(input.current)input.current.value='';}}>Очистить черновик</button></>}
      {cap.review&&<div className="stack">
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
      {busy&&<span role="status">Обработка…</span>}
      {error&&<span role="alert">{error}</span>}
      {notice&&<span role="status">{notice}</span>}
    </section>}
  </div>;
}
