import {useEffect,useRef,useState,type ReactNode} from 'react';
import {get,post,put,getToken,ApiError,rub} from '../api.ts';
import {useMe} from '../ui.tsx';
import {readPreference,readSave,readChoices,readBrowse,moveBrand,newPreferenceRequestId,type Preference,type SaveCommand,type BrowseCommand} from './shopBrandPreferenceView.ts';

type Props={category:string;categoryName:string;eligible:boolean;add:(id:string)=>void;cart:Record<string,number>;children:ReactNode};
const path='/api/shop/brand-preferences';
export function ShopBrandPreferencePanel(p:Props){
  const {me}=useMe(),token=getToken();
  if(!p.eligible||!me?.id||!token)return <>{p.children}</>;
  return <Session key={JSON.stringify([me.id,token,p.category])} {...p} token={token}/>;
}
function Session(p:Props&{token:string}){
  const [pref,setPref]=useState<Preference|null>(null),[draft,setDraft]=useState<string[]>([]);
  const [editing,setEditing]=useState(false),[ranked,setRanked]=useState(false);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [query,setQuery]=useState(''),[choiceQuery,setChoiceQuery]=useState(''),[choices,setChoices]=useState<ReturnType<typeof readChoices>>(null);
  const [result,setResult]=useState<ReturnType<typeof readBrowse>>(null);
  const [pending,setPending]=useState<SaveCommand|null>(null);
  const alive=useRef(false),epoch=useRef(0),lock=useRef(false),invalid=useRef(false);
  const live=()=>alive.current&&!invalid.current&&getToken()===p.token&&document.visibilityState!=='hidden'&&navigator.onLine!==false;
  const reset=()=>{
    epoch.current++;lock.current=false;setBusy(false);setPref(null);setDraft([]);setEditing(false);
    setRanked(false);setResult(null);setChoices(null);setPending(null);setQuery('');setChoiceQuery('');setMessage('');
  };
  const load=async()=>{
    reset();if(!live())return;
    const g=epoch.current;
    try{
      const data=readPreference(await get<unknown>(path+'?category='+encodeURIComponent(p.category)),p.category);
      if(live()&&g===epoch.current&&data){setPref(data);setDraft([...data.brands]);}
    }catch{/* disabled, denied or offline: ordinary catalog stays visible */}
  };
  useEffect(()=>{
    alive.current=true;
    const auth=()=>{invalid.current=true;reset();};
    const visibility=()=>{if(document.visibilityState==='hidden')reset();else void load();};
    const offline=()=>reset(),online=()=>void load();
    window.addEventListener('traksos-auth-external-change',auth);
    window.addEventListener('traksos-auth-expired',auth);
    window.addEventListener('offline',offline);window.addEventListener('online',online);
    document.addEventListener('visibilitychange',visibility);
    void load();
    return()=>{alive.current=false;epoch.current++;window.removeEventListener('traksos-auth-external-change',auth);
      window.removeEventListener('traksos-auth-expired',auth);window.removeEventListener('offline',offline);window.removeEventListener('online',online);
      document.removeEventListener('visibilitychange',visibility);};
  },[]);
  const run=async<T,>(fn:()=>Promise<T>,accept:(data:T)=>void,failed:(error:unknown)=>void)=>{
    if(!live()||lock.current)return;
    const g=epoch.current;lock.current=true;setBusy(true);setMessage('');
    try{const data=await fn();if(live()&&g===epoch.current)accept(data);}
    catch(e){if(live()&&g===epoch.current)failed(e);}
    finally{if(live()&&g===epoch.current){lock.current=false;setBusy(false);}}
  };
  const loadChoices=(q:string,page:number)=>{
    setChoices(null);setChoiceQuery(q);
    void run(async()=>{
      const v=readChoices(await post<unknown>('/api/shop/brand-choices',{category:p.category,query:q,page}),p.category,page);
      if(!v)throw Error('invalid choices');return v;
    },setChoices,()=>setMessage('Не удалось получить список производителей.'));
  };
  const save=()=>{
    if(!pref||!live()||lock.current)return;
    let cmd=pending;
    if(!cmd){try{cmd={category:p.category,expectedVersion:pref.version,requestId:newPreferenceRequestId(),brands:[...draft]};}
      catch{setMessage('Не удалось создать защищённый идентификатор запроса.');return;}}
    const submitted=cmd;setPending(submitted);setRanked(false);setResult(null);
    void run(async()=>{
      const data=readSave(await put<unknown>(path,submitted),submitted);
      if(!data)throw Error('invalid acknowledgement');return data;
    },data=>{setPref(data);setDraft([...data.brands]);setPending(null);setMessage('Настройки подтверждены сервером.');},
    e=>{
      if(e instanceof ApiError&&e.status===409){setPending(null);setMessage('Настройки изменились. Обновите список перед сохранением.');}
      else if(e instanceof ApiError&&e.status>0&&e.status<500){setPending(null);setMessage('Не удалось сохранить настройки. Проверьте список или обновите его.');}
      else setMessage('Сохранение не подтверждено. Повторите тот же запрос или обновите настройки.');
    });
  };
  const browse=(productPage:number,referencePage:number)=>{
    if(!pref||!pref.brands.length||pending||!live()||lock.current)return;
    const cmd:BrowseCommand={category:p.category,preferenceVersion:pref.version,productPage,referencePage};
    setRanked(true);setResult(null);setEditing(false);
    void run(async()=>{
      const data=readBrowse(await post<unknown>('/api/shop/preferred-browse',cmd),cmd);
      if(!data)throw Error('invalid browse');return data;
    },setResult,()=>{setRanked(false);setMessage('Приоритетная выдача недоступна. Показан обычный каталог; обновите настройки.');});
  };
  if(!pref||!live())return <>{p.children}</>;
  const dirty=JSON.stringify(pref.brands)!==JSON.stringify(draft);
  const edit=(next:string[])=>{if(!pending&&!lock.current){setDraft(next);setMessage('');}};
  const pager=(page:number,total:number,change:(n:number)=>void)=><div className="between">
    <button type="button" className="btn ghost small" disabled={busy||page===0} onClick={()=>change(page-1)}>Назад</button>
    <span className="note">Страница {page+1} · всего {total}</span>
    <button type="button" className="btn ghost small" disabled={busy||page>=1000||(page+1)*24>=total} onClick={()=>change(page+1)}>Дальше</button>
  </div>;
  return <>
    <section className="card stack" aria-label="Предпочтительные производители">
      <b>Предпочтительные производители · {p.categoryName}</b>
      <span className="note">Личные настройки. Приоритет не подтверждает совместимость и не исключает другие марки.</span>
      <span>{pref.brands.length?pref.brands.join(' → '):'Предпочтения не заданы'}</span>
      <div className="row">
        <button type="button" className="btn ghost small" disabled={busy} onClick={()=>{setEditing(!editing);setRanked(false);setResult(null);}}>Настроить</button>
        <button type="button" className="btn ghost small" disabled={busy||!!pending||(!ranked&&!pref.brands.length)}
          onClick={()=>{if(ranked){setRanked(false);setResult(null);}else browse(0,0);}}>{ranked?'Обычная выдача':'Сначала мои производители'}</button>
        <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void load()}>Обновить</button>
      </div>
      {message&&<span className="note" role="status">{message}</span>}
      {editing&&<div className="stack">
        <span className="note">Порядок от первого до последнего. До 12 производителей.</span>
        {draft.map((b,i)=><div className="between" key={b}>
          <span>{i+1}. {b}</span><div className="row">
            <button type="button" className="btn ghost small" aria-label={'Выше: '+b} disabled={busy||!!pending||i===0} onClick={()=>edit(moveBrand(draft,i,-1))}>↑</button>
            <button type="button" className="btn ghost small" aria-label={'Ниже: '+b} disabled={busy||!!pending||i===draft.length-1} onClick={()=>edit(moveBrand(draft,i,1))}>↓</button>
            <button type="button" className="btn ghost small" disabled={busy||!!pending} onClick={()=>edit(draft.filter(x=>x!==b))}>Убрать</button>
          </div></div>)}
        <input className="field" aria-label="Найти производителя" placeholder="Название производителя" maxLength={80}
          value={query} disabled={busy||!!pending} onChange={e=>{setQuery(e.currentTarget.value);setChoices(null);}}/>
        <button type="button" className="btn ghost small" disabled={busy||!!pending} onClick={()=>loadChoices(query,0)}>Найти в категории</button>
        {choices&&<div className="stack">
          {choices.labels.length===0&&<span className="note">На этой странице нет доступных названий.</span>}
          {choices.labels.map(b=><button type="button" className="chip" key={b} disabled={busy||!!pending||draft.length>=12||draft.includes(b)} onClick={()=>edit([...draft,b])}>{b}{draft.includes(b)?' · добавлен':''}</button>)}
          {choices.nextPage!==null&&<button type="button" className="btn ghost small" disabled={busy||!!pending} onClick={()=>loadChoices(choiceQuery,choices.nextPage!)}>Ещё производители</button>}
          {choices.capped&&<span className="note">Уточните название для продолжения поиска.</span>}
        </div>}
        <button type="button" className="btn ghost small" disabled={busy||!!pending||!draft.length} onClick={()=>edit([])}>Очистить список</button>
        <button type="button" className="btn" disabled={busy||(!pending&&!dirty)} onClick={save}>{pending?'Повторить сохранение':'Сохранить предпочтения'}</button>
      </div>}
    </section>
    {!ranked?p.children:!result?<div className="card note" role="status">Загружаем приоритетную выдачу…</div>:<div className="stack">
      <span className="note">Сначала выбранные марки, затем остальные. Наличие и цены могут изменяться между страницами.</span>
      <b>Товары</b>
      {!result.products.items.length&&<span className="note">На странице нет товаров.</span>}
      {result.products.items.map(x=><div key={x.id} className="card stack">
        <b>{x.name}</b><span className="note">{[x.brand,x.article,x.spec].filter(Boolean).join(' · ')}</span>
        {x.brand&&pref.brands.includes(x.brand)&&<span className="note">Предпочтительный производитель</span>}
        <div className="between"><b>{rub(x.price)}</b><span>{x.inStock?'В наличии':`Под заказ · от ${x.leadDays} дн.`}</span>
          <button type="button" className="btn small" disabled={busy} onClick={()=>{if(live())p.add(x.id);}}>{p.cart[x.id]?`В корзине · ${p.cart[x.id]}`:'В корзину'}</button></div>
      </div>)}
      {pager(result.products.page,result.products.total,n=>browse(n,result.references.page))}
      <b>Справочные позиции</b><span className="note">Цена и наличие не подтверждены. Не добавляются в корзину.</span>
      {!result.references.items.length&&<span className="note">На странице нет справочных позиций.</span>}
      {result.references.items.map(x=><div key={x.id} className="card stack"><b>{x.name}</b><span className="note">{x.brand} · {x.article}</span></div>)}
      {pager(result.references.page,result.references.total,n=>browse(result.products.page,n))}
    </div>}
  </>;
}
