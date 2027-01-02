import {useLayoutEffect,useRef,useState} from 'react';
import {api} from '../api.ts';
import {useMe} from '../ui.tsx';

const path='/api/insurance-reminders/settings';
function decode(value:unknown):boolean{
 if(!value||typeof value!=='object'||typeof (value as {enabled?:unknown}).enabled!=='boolean')throw Error('invalid reminder setting');
 return (value as {enabled:boolean}).enabled;
}
export function InsuranceReminderSettings(){
 const {me}=useMe();
 if(!me?.id)return null;
 return <ScopedSettings key={me.id}/>;
}
function ScopedSettings(){
 const [enabled,setEnabled]=useState<boolean|null>(null),[busy,setBusy]=useState(true);
 const [message,setMessage]=useState(''),[ended,setEnded]=useState(false);
 const [readAt,setReadAt]=useState<number|null>(null);
 const active=useRef(false),pending=useRef<AbortController|null>(null);
 const run=async(desired?:boolean)=>{
  if(!active.current||pending.current)return;
  const controller=new AbortController();pending.current=controller;
  const current=()=>active.current&&pending.current===controller&&!controller.signal.aborted;
  setEnabled(null);setReadAt(null);setBusy(true);setMessage('');
  let confirmed=false;
  try{
   if(desired!==undefined){
    try{await api('PUT',path,{enabled:desired},{signal:controller.signal});confirmed=true;}
    catch{/* A failed transport does not establish whether the write committed. */}
   }
   if(!current())return;
   const actual=decode(await api<unknown>('GET',path,undefined,{signal:controller.signal}));
   if(!current())return;
   setEnabled(actual);setReadAt(Date.now());
   if(desired!==undefined)setMessage(confirmed&&actual===desired?
    'Настройка сохранена и проверена.':
    'Результат сохранения не подтверждён. Показана текущая настройка сервера.');
  }catch{
   if(current())setMessage(desired===undefined?'Не удалось загрузить настройку.':'Не удалось проверить результат сохранения. Обновите настройку перед повтором.');
  }finally{if(current()){pending.current=null;setBusy(false);}}
 };
 useLayoutEffect(()=>{
  active.current=true;
  const invalidate=()=>{active.current=false;pending.current?.abort();pending.current=null;setEnabled(null);setReadAt(null);setBusy(false);setMessage('');setEnded(true);};
  window.addEventListener('traksos-auth-session-change',invalidate);
  void run();
  return ()=>{active.current=false;pending.current?.abort();pending.current=null;window.removeEventListener('traksos-auth-session-change',invalidate);};
 },[]);
 return <div className="card stack">
  <b>Напоминания о страховке</b>
  <span className="note">За 30, 7 и 1 день до указанного срока страховки. Настройка относится к владельцу; её сохранение не подтверждает доставку уведомлений.</span>
  {readAt!==null&&<span className="note">Последняя сверка: {new Date(readAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})} МСК</span>}
  {ended?<span role="status">Сессия изменилась. Откройте настройки снова.</span>:busy?<span role="status">Проверяем настройку…</span>:enabled===null?
   <button type="button" className="btn ghost small" onClick={()=>void run()}>Обновить настройку</button>:
   <><label className="row"><input type="checkbox" checked={enabled} onChange={e=>void run(e.target.checked)}/><span>Получать напоминания</span></label>
   <button type="button" className="btn ghost small" onClick={()=>void run()}>Сверить настройку страховки</button></>}
  {message&&<span role={enabled===null?'alert':'status'}>{message}</span>}
 </div>;
}
