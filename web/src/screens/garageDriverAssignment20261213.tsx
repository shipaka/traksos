import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {ApiError,get,getSessionEpoch,getToken,post} from '../api.ts';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import './garageDriverAssignment20261213.css';

type Phase='edit'|'saving'|'uncertain'|'checking'|'checked';
type Draft={id:string;phone:string;phase:Phase;message:string;invalid?:boolean};
type Focus='field'|'entry'|'check'|'status'|'receipt';

function normalizePhone(input:string){
  if(!/^[+\d\s()\-]+$/.test(input))return null;
  const d=input.replace(/\D/g,'');
  if((d[0]==='7'||d[0]==='8')&&d.length===11)return '+7'+d.slice(1);
  return d[0]==='9'&&d.length===10?'+7'+d:null;
}

export function useGarageDriverAssignment(reloadGarage:()=>Promise<unknown>){
  const [draft,setDraft]=useState<Draft|null>(null);
  const [receipt,setReceipt]=useState('');
  const alive=useRef(false),work=useRef(false),focusPlan=useRef<{goal:Focus;origin:HTMLElement|null;vehicle:string}|null>(null);
  const entries=useRef(new Map<string,HTMLButtonElement>()),field=useRef<HTMLInputElement>(null),check=useRef<HTMLButtonElement>(null),status=useRef<HTMLParagraphElement>(null),receiptRef=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{
    alive.current=true;
    const respect=(e:FocusEvent)=>{
      if(focusPlan.current&&e.target!==focusPlan.current.origin&&e.target!==document.body)focusPlan.current=null;
    };
    document.addEventListener('focusin',respect);
    return ()=>{alive.current=false;document.removeEventListener('focusin',respect);};
  },[]);
  const plan=(goal:Focus,vehicle:string,origin?:HTMLElement|null)=>{
    if(!origin||document.activeElement===origin)focusPlan.current={goal,vehicle,origin:origin??null};
  };
  useLayoutEffect(()=>{
    const f=focusPlan.current;if(!f||draft?.phase==='saving'||draft?.phase==='checking')return;
    const element=f.goal==='field'?field.current:f.goal==='entry'?entries.current.get(f.vehicle):
      f.goal==='check'?check.current:f.goal==='status'?status.current:receiptRef.current;
    if(!element)return;
    if(f.origin&&document.activeElement!==f.origin&&document.activeElement!==document.body)return;
    focusPlan.current=null;element.focus({preventScroll:true});element.scrollIntoView({block:'nearest',behavior:'instant'});keepQueueControlVisible(element);
  },[draft,receipt]);
  function originCurrent(){
    const token=getToken(),epoch=getSessionEpoch();
    return ()=>alive.current&&token===getToken()&&epoch===getSessionEpoch();
  }
  const locked=!!draft&&draft.phase!=='edit';
  function toggleVehicleDetails(id:string,collapsed:boolean,origin:HTMLElement){
    if(draft?.phase!=='edit')return;
    if(draft.id!==id){setDraft(null);focusPlan.current=null;return;}
    if(collapsed){focusPlan.current=null;return;}
    plan('field',id,origin);setDraft({...draft});
  }
  async function submit(id:string,origin:HTMLElement){
    if(work.current||draft?.id!==id||draft.phase!=='edit')return;
    const phone=normalizePhone(draft.phone);
    if(!phone){plan('field',id,origin);setDraft({...draft,invalid:true,message:'Укажите полный номер телефона. Например: +7 900 000-00-00.'});return;}
    const current=originCurrent();
    work.current=true;plan('receipt',id,origin);setReceipt('');
    setDraft({...draft,phone,phase:'saving',message:'Закрепляем водителя…',invalid:false});
    function finishFocus(next:Focus){
      if(focusPlan.current?.vehicle===id)focusPlan.current.goal=next;
    }
    try{
      const answer=await post<unknown>('/api/vehicles/'+encodeURIComponent(id)+'/driver',{phone});
      if(!current())return;
      if(!answer||typeof answer!=='object'||!('driverId' in answer)||typeof answer.driverId!=='string'||!answer.driverId)
        throw new Error('No confirmed assignment receipt');
      setDraft(null);setReceipt('Водитель закреплён. Он входит по своему номеру.');void reloadGarage();
    }catch(error){
      if(!current())return;
      if(error instanceof ApiError&&[400,403,404].includes(error.status)){
        finishFocus('field');
        setDraft({...draft,message:error.message||'Назначение отклонено.',invalid:error.code==='bad_phone'});
      }else{
        finishFocus('check');
        setDraft({...draft,phone,phase:'uncertain',message:'Результат не подтверждён. Сначала проверьте текущее назначение.'});
      }
    }finally{work.current=false;}
  }
  async function readBack(id:string,origin:HTMLElement){
    if(work.current||draft?.id!==id||!['uncertain','checked'].includes(draft.phase))return;
    const current=originCurrent();
    work.current=true;plan('status',id,origin);
    setDraft({...draft,phase:'checking',message:'Проверяем текущее назначение…'});
    try{
      const cars=await get<unknown>('/api/vehicles');if(!current())return;
      if(!Array.isArray(cars)||!cars.every(c=>c&&typeof c.id==='string'))throw new Error('Incomplete vehicle list');
      const matches=cars.filter(c=>c.id===id);
      if(matches.length>1)throw new Error('Ambiguous vehicle');
      const car=matches[0];
      if(car&&car.driver_id!==null&&(typeof car.driver_id!=='string'||!car.driver_id))throw new Error('Incomplete assignment');
      const message=!car?'Эта машина больше недоступна в вашем гараже.':
        typeof car.driver_id==='string'?'Сейчас на машине есть водитель. По этому ответу нельзя сверить его полный номер.':'Сейчас на машине нет закреплённого водителя.';
      setDraft({...draft,phase:'checked',message});
    }catch{
      if(!current())return;
      if(focusPlan.current?.vehicle===id)focusPlan.current.goal='check';
      setDraft({...draft,phase:'uncertain',message:'Не удалось проверить назначение. Повторите только чтение.'});
    }finally{work.current=false;}
  }
  function entry(id:string,change:boolean,otherBusy:boolean){
    return <button type="button" className="btn ghost small" aria-disabled={locked||otherBusy} ref={node=>{if(node)entries.current.set(id,node);else entries.current.delete(id);}}
      onClick={e=>{if(locked||work.current||otherBusy)return;plan('field',id,e.currentTarget);setReceipt('');setDraft({id,phone:'+7 ',phase:'edit',message:''});}}>
      {change?'Сменить водителя':'Назначить водителя'}
    </button>;
  }
  function editor(id:string,vehicle:string){
    if(draft?.id!==id)return null;
    const pending=draft.phase==='saving'||draft.phase==='checking';
    return <form className="garage-driver-editor stack" aria-label={'Водитель: '+vehicle} onFocus={e=>keepQueueControlVisible(e.target)}
      onSubmit={e=>{e.preventDefault();const origin=document.activeElement;if(origin instanceof HTMLElement)void submit(id,origin);}}>
      <b>Водитель этой машины</b><span className="note">{vehicle}</span>
      <label className="stack"><span className="label">Номер телефона водителя</span><input ref={field} className="field" type="tel" inputMode="tel" autoComplete="off"
        value={draft.phone} readOnly={locked} aria-invalid={draft.invalid||undefined}
        aria-describedby={draft.invalid?'garage-driver-message':undefined}
        onChange={e=>setDraft({...draft,phone:e.target.value,message:'',invalid:false})}/></label>
      {draft.message&&<p id="garage-driver-message" ref={status} role={draft.invalid||draft.phase==='uncertain'?'alert':'status'} tabIndex={-1}>{draft.message}</p>}
      <div className="grid2">
        {draft.phase==='edit'||draft.phase==='saving'?<>
          <button type="submit" className="btn small garage-driver-submit" disabled={pending}>{pending?'Закрепляем…':'Закрепить'}</button>
          <button type="button" className="btn ghost small" disabled={pending} onClick={e=>{plan('entry',id,e.currentTarget);setDraft(null);}}>Отмена</button>
        </>:<>
          <button type="button" ref={check} className="btn ghost small" aria-disabled={pending} onClick={e=>void readBack(id,e.currentTarget)}>Проверить назначение</button>
          {draft.phase==='checked'&&<button type="button" className="btn ghost small" onClick={e=>{
            plan('receipt',id,e.currentTarget);setReceipt('Текущее назначение сверено. '+draft.message);
            setDraft(null);void reloadGarage();
          }}>Закрыть после сверки</button>}
        </>}
      </div>
      <span className="note">Водитель видит только эту машину и свои заявки. SOS ему доступен всегда.</span>
    </form>;
  }
  return {draft,locked,receipt,receiptRef,entry,editor,toggleVehicleDetails};
}
