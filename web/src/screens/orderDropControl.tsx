import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ApiError,getSessionEpoch,post} from '../api.ts';
import {useToast} from '../ui.tsx';

const dropStatusText=(status:unknown)=>status==='no_performer'
  ?'Вы отказались. Другой исполнитель пока не найден.'
  :status==='searching'?'Вы отказались. Ищем замену.':'Вы отказались от заявки.';

export function OrderDropControl({orderId,consult=false,unavailable=false}:{orderId:string;consult?:boolean;unavailable?:boolean}){
  const toast=useToast();
  const [open,setOpen]=useState(false);
  const [reason,setReason]=useState('');
  const [phase,setPhase]=useState<'ready'|'sending'|'unknown'|'denied'>('ready');
  const [error,setError]=useState('');
  const [online,setOnline]=useState(()=>navigator.onLine);
  const pending=useRef(false);
  const alive=useRef(false);
  const openButton=useRef<HTMLButtonElement>(null);
  const reasonInput=useRef<HTMLInputElement>(null);
  const result=useRef<HTMLParagraphElement>(null);
  const restore=useRef(false);
  useEffect(()=>{
    const network=()=>setOnline(navigator.onLine);
    window.addEventListener('online',network);
    window.addEventListener('offline',network);
    return ()=>{window.removeEventListener('online',network);window.removeEventListener('offline',network);};
  },[]);
  useLayoutEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useLayoutEffect(()=>{
    if(open)reasonInput.current?.focus({preventScroll:true});
    else if(restore.current){restore.current=false;openButton.current?.focus({preventScroll:true});}
  },[open]);
  useLayoutEffect(()=>{
    if((phase==='unknown'||phase==='denied')&&document.activeElement===document.body)result.current?.focus({preventScroll:true});
  },[phase]);
  async function submit(){
    const trimmed=reason.trim();
    if(!navigator.onLine||phase!=='ready'||pending.current||unavailable||trimmed.length<2||trimmed.length>300)return;
    const epoch=getSessionEpoch();
    const isCurrent=()=>alive.current&&getSessionEpoch()===epoch;
    pending.current=true;
    setError('');setPhase('sending');
    try{
      const answer=await post<{ok?:unknown;orderId?:unknown;status?:unknown}>('/api/orders/'+encodeURIComponent(orderId)+'/drop',{reason:trimmed});
      if(!isCurrent())return;
      if(answer?.ok!==true||answer.orderId!==orderId){setPhase('unknown');return;}
      toast(dropStatusText(answer.status));
      location.hash='#/work';
    }catch(error){
      if(!isCurrent())return;
      if(error instanceof ApiError&&error.status===400&&error.code==='validation'){
        setError('Не удалось принять причину. Проверьте текст от 2 до 300 символов.');
        setPhase('ready');
      }else if(error instanceof ApiError&&[401,403,404,409].includes(error.status)){
        setPhase('denied');
      }else setPhase('unknown');
    }finally{pending.current=false;}
  }
  if(!open)return <button ref={openButton} type="button" className="btn bad" disabled={unavailable}
    onClick={()=>setOpen(true)}>{consult?'Не могу проконсультировать':'Не смогу приехать'}</button>;
  if(phase==='unknown'||phase==='denied')return <section className="card stack" aria-label="Результат отказа">
    <p ref={result} tabIndex={-1} role="alert">{phase==='unknown'
      ?'Не удалось подтвердить отказ. Не отправляйте его повторно. Проверьте список своих заявок.'
      :'Отказ недоступен. Проверьте актуальное состояние в списке своих заявок.'}</p>
    <a className="btn ghost small" href="#/work/jobs">К моим заявкам</a>
  </section>;
  return <form className="card stack" aria-label={consult?'Отказ от консультации':'Отказ от выезда'}
    onSubmit={event=>{event.preventDefault();void submit();}}>
    <b>{consult?'Не можете проконсультировать?':'Не сможете приехать?'}</b>
    <span className="note">После подтверждения система попробует найти другого исполнителя.</span>
    <label className="stack"><span className="label">Причина</span><input ref={reasonInput}
      className="field" placeholder="Причина" value={reason} maxLength={300} readOnly={phase==='sending'}
      onChange={event=>setReason(event.target.value)} /></label>
    {!online&&<p role="status">{phase==='sending'?'Нет связи. Ждём подтверждения запроса.':'Нет связи. Отказ не отправлен.'}</p>}
    {error&&<p role="alert">{error}</p>}
    <div className="row">
      <button type="submit" className="btn bad" disabled={!online||unavailable||phase==='sending'||reason.trim().length<2}>
        {phase==='sending'?'Отправляем…':'Отказаться'}
      </button>
      <button type="button" className="btn ghost" disabled={phase==='sending'}
        onClick={()=>{restore.current=true;setReason('');setError('');setOpen(false);}}>Оставить заявку</button>
    </div>
  </form>;
}
