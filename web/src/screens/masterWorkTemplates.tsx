import {useEffect,useRef,useState} from 'react';
import {ApiError,get,getToken,post,put} from '../api.ts';
import {useMe} from '../ui.tsx';

const path='/api/master/work-templates';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Draft={title:string;unit:string;quantityMilli:number;referenceUnitPriceKopecks:number|null};
type Revision=Draft & {templateId:string;revision:number;archived:boolean;createdAt:string};
type Form={title:string;unit:string;quantity:string;price:string};
type Mutation={kind:'create';id:string;draft:Draft}|{kind:'edit';id:string;expectedRevision:number;draft:Draft}|{kind:'archive';id:string;expectedRevision:number};
const emptyForm=():Form=>({title:'',unit:'работа',quantity:'1',price:''});
function decimal(s:string,places:number,max:number){
  const value=s.trim().replace(',','.');
  if(!new RegExp('^\\d+(?:\\.\\d{1,'+places+'})?$').test(value)||value.length>18)throw Error('invalid');
  const [whole,fraction='']=value.split('.');
  const n=Number(whole)*10**places+Number(fraction.padEnd(places,'0'));
  if(!Number.isSafeInteger(n)||n<0||n>max)throw Error('invalid');
  return n;
}
function draft(f:Form):Draft{
  const title=f.title.trim(),unit=f.unit.trim(),quantityMilli=decimal(f.quantity,3,1000000);
  if(title.length<2||title.length>80||unit.length<1||unit.length>24||quantityMilli<1||/[\u0000-\u001f\u007f]/.test(title+unit))throw Error('invalid');
  return {title,unit,quantityMilli,referenceUnitPriceKopecks:f.price.trim()===''?null:decimal(f.price,2,100000000)};
}
const integer=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max;
function row(v:unknown):Revision{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('invalid response');
  const x=v as Record<string,unknown>;
  if(typeof x.templateId!=='string'||!uuid.test(x.templateId)||!integer(x.revision,1,2147483647)||
     typeof x.title!=='string'||x.title.length<2||x.title.length>80||typeof x.unit!=='string'||x.unit.length<1||x.unit.length>24||
     !integer(x.quantityMilli,1,1000000)||(x.referenceUnitPriceKopecks!==null&&!integer(x.referenceUnitPriceKopecks,0,100000000))||
     typeof x.archived!=='boolean'||typeof x.createdAt!=='string'||!Number.isFinite(Date.parse(x.createdAt)))throw Error('invalid response');
  return {templateId:x.templateId,revision:x.revision,title:x.title,unit:x.unit,quantityMilli:x.quantityMilli,
    referenceUnitPriceKopecks:x.referenceUnitPriceKopecks,archived:x.archived,createdAt:x.createdAt};
}
function list(v:unknown){
  if(!Array.isArray(v)||v.length>100)throw Error('invalid response');
  const rows=v.map(row);
  if(rows.some(x=>x.archived)||new Set(rows.map(x=>x.templateId)).size!==rows.length)throw Error('invalid response');
  return rows;
}
function newId(){
  const b=crypto.getRandomValues(new Uint8Array(16));b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  const hex=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
const display=(n:number,places:number)=>(n/10**places).toLocaleString('ru-RU',{maximumFractionDigits:places,useGrouping:false});
const formOf=(r:Revision):Form=>({title:r.title,unit:r.unit,quantity:display(r.quantityMilli,3),price:r.referenceUnitPriceKopecks===null?'':display(r.referenceUnitPriceKopecks,2)});
function caption(r:Revision){return display(r.quantityMilli,3)+' '+r.unit+' · '+(r.referenceUnitPriceKopecks===null?'без справочной цены':display(r.referenceUnitPriceKopecks,2)+' ₽ за единицу (справочно)');}

/** Mount only in the master cabinet. No automatic requests or order mutations. */
export function MasterWorkTemplates(){
  const {me,mode}=useMe();
  const token=getToken();
  if(mode!=='performer'||!me?.roles.includes('master')||me.performer?.kind!=='master'||!token||!('masterWorkTemplatesEnabled' in me)||me.masterWorkTemplatesEnabled!==true)return null;
  return <ForSession key={me.id+':'+token} token={token}/>;
}
function ForSession({token}:{token:string}){
  const [rows,setRows]=useState<Revision[]|null>(null);
  const [archivePage,setArchivePage]=useState<{items:Revision[];next:string|null}|null>(null);
  const [form,setForm]=useState<Form>(emptyForm);
  const [edit,setEdit]=useState<Revision|null>(null);
  const [confirm,setConfirm]=useState<Revision|null>(null);
  const [history,setHistory]=useState<{id:string;items:Revision[];next:number|null}|null>(null);
  const [pending,setPending]=useState<Mutation|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const active=useRef(true),running=useRef(false);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const valid=()=>active.current&&getToken()===token;
  function begin(){if(running.current||!valid())return false;running.current=true;setBusy(true);setError('');setNotice('');return true;}
  function end(){running.current=false;if(valid())setBusy(false);}
  function reset(){setForm(emptyForm());setEdit(null);setConfirm(null);}
  async function loadRows(){const data=list(await get<unknown>(path));if(valid())setRows(data);}
  async function load(){
    if(pending||!begin())return;
    try{await loadRows();if(valid()){reset();setHistory(null);}}
    catch{if(valid()){setRows(null);setArchivePage(null);setHistory(null);reset();setError('Не удалось загрузить шаблоны. Повторите запрос.');}}
    finally{end();}
  }
  async function loadArchive(after?:string){
    if(pending||!begin())return;
    try{
      const data=await get<unknown>(path+'/archive'+(after?'?afterTemplateId='+encodeURIComponent(after):''));
      if(!data||typeof data!=='object')throw Error('invalid response');
      const x=data as {items?:unknown;nextAfter?:unknown};
      if(!Array.isArray(x.items)||x.items.length>50||
        (x.nextAfter!==null&&(typeof x.nextAfter!=='string'||!uuid.test(x.nextAfter))))throw Error('invalid response');
      const items=x.items.map(row);
      if(items.some((r,i)=>!r.archived||(i>0&&r.templateId.toLowerCase()<=items[i-1].templateId.toLowerCase())||
        (after!==undefined&&r.templateId.toLowerCase()<=after.toLowerCase()))||
        (x.nextAfter!==null&&(!items.length||x.nextAfter!==items[items.length-1].templateId)))throw Error('invalid response');
      if(valid()){setArchivePage({items,next:x.nextAfter as string|null});setHistory(null);}
    }catch(e){if(valid()){
      setArchivePage(null);setHistory(null);
      if(e instanceof ApiError&&[401,403].includes(e.status)){setRows(null);reset();}
      setError('Не удалось загрузить архив. Повторите запрос.');
    }}finally{end();}
  }
  async function readHistory(id:string,next?:number){
    if(pending||!begin())return;
    try{
      const data=await get<unknown>(path+'/'+id+'/history'+(next===undefined?'':'?beforeRevision='+next));
      if(!data||typeof data!=='object')throw Error('invalid response');
      const x=data as {items?:unknown;nextBefore?:unknown};
      if(!Array.isArray(x.items)||x.items.length>50||(x.nextBefore!==null&&!integer(x.nextBefore,1,2147483646)))throw Error('invalid response');
      const items=x.items.map(row);
      if(items.some((r,i)=>r.templateId!==id||(i>0&&r.revision>=items[i-1].revision)||(next!==undefined&&r.revision>=next))||
        (x.nextBefore!==null&&(!items.length||x.nextBefore!==items[items.length-1].revision)))throw Error('invalid response');
      if(valid())setHistory(old=>({id,items:next!==undefined&&old?.id===id?[...old.items,...items]:items,next:x.nextBefore as number|null}));
    }catch(e){if(valid()){setHistory(null);if(e instanceof ApiError&&[401,403].includes(e.status)){setRows(null);setArchivePage(null);reset();}setError('Не удалось загрузить историю.');}}finally{end();}
  }
  async function send(m:Mutation){
    if(!begin())return;
    setPending(m);
    try{
      const result=m.kind==='create'?await post<unknown>(path,{templateId:m.id,draft:m.draft}):
        m.kind==='edit'?await put<unknown>(path+'/'+m.id,{expectedRevision:m.expectedRevision,draft:m.draft}):
        await post<unknown>(path+'/'+m.id+'/archive',{expectedRevision:m.expectedRevision});
      if(!result||typeof result!=='object')throw Error('invalid response');
      const x=result as {revision?:unknown;replayed?:unknown};
      const saved=row(x.revision);
      if(typeof x.replayed!=='boolean'||saved.templateId!==m.id||saved.revision!==(m.kind==='create'?1:m.expectedRevision+1)||saved.archived!==(m.kind==='archive'))throw Error('invalid response');
      if(m.kind!=='archive'&&(saved.title!==m.draft.title||saved.unit!==m.draft.unit||saved.quantityMilli!==m.draft.quantityMilli||saved.referenceUnitPriceKopecks!==m.draft.referenceUnitPriceKopecks))throw Error('invalid response');
      if(!valid())return;
      setPending(null);reset();setHistory(null);setRows(null);setArchivePage(null);
      setNotice(m.kind==='archive'?'Шаблон в архиве.':'Шаблон сохранён.');
      try{await loadRows();}catch{if(valid())setError('Изменение подтверждено, но список не обновился. Загрузите его снова.');}
    }catch(e){
      if(!valid())return;
      if(e instanceof ApiError&&[400,403,404,409].includes(e.status)&&e.code!=='session_changed'){
        setPending(null);setRows(null);setArchivePage(null);setHistory(null);reset();
        setError('Изменение отклонено. Обновите список перед новой попыткой.');
      }else setError('Ответ не подтверждён. Повторите именно этот запрос, не создавая новый шаблон.');
    }finally{end();}
  }
  const disabled=busy||!!pending;
  function save(){
    try{const d=draft(form);void send(edit?{kind:'edit',id:edit.templateId,expectedRevision:edit.revision,draft:d}:{kind:'create',id:newId(),draft:d});}
    catch{setError('Проверьте название, единицу, количество (до 1000) и справочную цену (до 1 000 000 ₽).');}
  }
  return <section className="stack" aria-label="Личные шаблоны работ">
    <div className="card">
      <b>Личные шаблоны работ</b>
      <p className="note">Черновики описаний работ. Справочная цена не меняет тариф, расчёт заявки или фактическую оплату.</p>
      <button type="button" className="btn" disabled={disabled} onClick={()=>void load()}>Загрузить шаблоны</button>
      <button type="button" className="btn" disabled={disabled} onClick={()=>void loadArchive()}>Загрузить архив</button>
      {busy&&<span role="status">Обработка…</span>}
      {error&&<span role="alert">{error}</span>}
      {notice&&<span role="status">{notice}</span>}
      {pending&&<button type="button" className="btn" disabled={busy} onClick={()=>void send(pending)}>Повторить тот же запрос</button>}
    </div>
    {rows!==null&&<>
      {rows.length===0&&<div className="card note">Активных шаблонов нет.</div>}
      {rows.map(r=><div className="card" key={r.templateId}>
        <b>{r.title}</b><span className="note">{caption(r)} · версия {r.revision}</span>
        <button type="button" className="btn" disabled={disabled} onClick={()=>{setEdit(r);setForm(formOf(r));setConfirm(null);}}>Редактировать {r.title}</button>
        <button type="button" className="btn" disabled={disabled} onClick={()=>void readHistory(r.templateId)}>История {r.title}</button>
        <button type="button" className="btn" disabled={disabled} onClick={()=>setConfirm(r)}>В архив {r.title}</button>
      </div>)}
      {confirm&&<div className="card"><b>Архивировать «{confirm.title}»?</b><p className="note">История сохранится.</p>
        <button type="button" className="btn" disabled={disabled} onClick={()=>void send({kind:'archive',id:confirm.templateId,expectedRevision:confirm.revision})}>Подтвердить архивирование</button>
        <button type="button" className="btn" disabled={disabled} onClick={()=>setConfirm(null)}>Отмена</button></div>}
      <form className="card stack" onSubmit={e=>{e.preventDefault();if(!disabled)save();}}>
        <b>{edit?'Редактирование шаблона':'Новый шаблон'}</b>
        <label>Название<input value={form.title} maxLength={80} disabled={disabled} onChange={e=>setForm({...form,title:e.target.value})}/></label>
        <label>Единица измерения<input value={form.unit} maxLength={24} disabled={disabled} onChange={e=>setForm({...form,unit:e.target.value})}/></label>
        <label>Количество<input inputMode="decimal" value={form.quantity} maxLength={18} disabled={disabled} onChange={e=>setForm({...form,quantity:e.target.value})}/></label>
        <label>Справочная цена за единицу, ₽ (необязательно)<input inputMode="decimal" value={form.price} maxLength={18} disabled={disabled} onChange={e=>setForm({...form,price:e.target.value})}/></label>
        <button type="submit" className="btn" disabled={disabled}>Сохранить шаблон</button>
        {edit&&<button type="button" className="btn" disabled={disabled} onClick={reset}>Отменить редактирование</button>}
      </form>
    </>}
    {archivePage&&<section className="card stack" aria-label="Архив шаблонов">
      <b>Архив шаблонов</b><p className="note">Архивные работы доступны только для просмотра. Чтобы увидеть недавно архивированные шаблоны, загрузите архив снова.</p>
      {archivePage.items.length===0&&<span className="note">Архивных шаблонов на этой странице нет.</span>}
      {archivePage.items.map(r=><div className="stack" key={r.templateId}>
        <b>{r.title}</b><span className="note">{caption(r)} · архивная версия {r.revision}</span>
        <button type="button" className="btn" disabled={disabled} onClick={()=>void readHistory(r.templateId)}>История архивного шаблона {r.title}</button>
      </div>)}
      {archivePage.next!==null&&<button type="button" className="btn" disabled={disabled} onClick={()=>void loadArchive(archivePage.next!)}>Следующая страница архива</button>}
      <button type="button" className="btn" disabled={disabled} onClick={()=>{setArchivePage(null);setHistory(null);}}>Закрыть архив</button>
    </section>}
    {history&&<div className="card stack"><b>История версий</b>
      {history.items.map(r=><div key={r.revision}><b>Версия {r.revision}{r.archived?' · архив':''}</b><div>{r.title}</div><span className="note">{caption(r)}</span></div>)}
      {history.next!==null&&<button type="button" className="btn" disabled={disabled} onClick={()=>void readHistory(history.id,history.next!)}>Ещё версии</button>}
      <button type="button" className="btn" disabled={disabled} onClick={()=>setHistory(null)}>Закрыть историю</button>
    </div>}
  </section>;
}
