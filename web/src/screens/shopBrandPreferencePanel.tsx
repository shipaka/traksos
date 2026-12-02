import {useEffect,useRef,useState,type ReactNode} from 'react';
import {get,post,put,getToken,ApiError,rub} from '../api.ts';
import {useMe} from '../ui.tsx';
import {readPreference,readSave,readPreferenceReceipt,readPreferenceHistory,readChoices,readBrowse,moveBrand,newPreferenceRequestId,type Preference,type SaveCommand,type BrowseCommand} from './shopBrandPreferenceView.ts';

import {PersonalPreferencePending,canRetryPersonalPreference} from './shopBrandPreferencePending.ts';
import {validOrganizationContext,readOrganizationCapability,readOrganizationSave,readOrganizationChoices,readOrganizationBrowse,type ShopOrganizationContext,type OrganizationScope} from './shopOrganizationBrandView.ts';

type Props={organizationContext?:ShopOrganizationContext;category:string;categoryName:string;eligible:boolean;add:(id:string)=>void;cart:Record<string,number>;children:ReactNode};
const path='/api/shop/brand-preferences';
export function ShopBrandPreferencePanel(p:Props){
  const {me}=useMe(),token=getToken();
  if(!p.eligible||!me?.id||!token)return <>{p.children}</>;
  const host=validOrganizationContext(p.organizationContext)?p.organizationContext:undefined;
  return <Mode key={JSON.stringify([me.id,token,p.category,host])} {...p} organizationContext={host} token={token}/>;
}
function Mode(p:Props&{token:string}){
  const [corporate,setCorporate]=useState(false);
  const host=p.organizationContext;
  return <>
    {host&&<section className="card stack">
      <b>Настройки каталога</b>
      <span className="note">{host.displayName} · выберите область настроек</span>
      <div className="row">
        <button type="button" className="chip" aria-pressed={!corporate} onClick={()=>setCorporate(false)}>Личные</button>
        <button type="button" className="chip" aria-pressed={corporate} onClick={()=>setCorporate(true)}>Автопарк</button>
      </div>
    </section>}
    <Session key={corporate?'corporate':'personal'} {...p} host={corporate?host:undefined}/>
  </>;
}
function Session(p:Props&{token:string;host?:ShopOrganizationContext}){
  const [pref,setPref]=useState<Preference|null>(null),[draft,setDraft]=useState<string[]>([]);
  const [org,setOrg]=useState<{scope:OrganizationScope;canEdit:boolean;canBrowse:boolean}|null>(null);
  const [checked,setChecked]=useState(false);
  const canEdit=!p.host||org?.canEdit===true,canBrowse=!p.host||org?.canBrowse===true;
  const [editing,setEditing]=useState(false),[ranked,setRanked]=useState(false);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [query,setQuery]=useState(''),[choiceQuery,setChoiceQuery]=useState(''),[choices,setChoices]=useState<ReturnType<typeof readChoices>>(null);
  const [result,setResult]=useState<ReturnType<typeof readBrowse>>(null);
  const [history,setHistory]=useState<ReturnType<typeof readPreferenceHistory>>(null);
  const [pending,setPending]=useState<(SaveCommand&{scope?:OrganizationScope})|null>(null);
  const personalPending=useRef(new PersonalPreferencePending(p.category));
  const alive=useRef(false),epoch=useRef(0),lock=useRef(false),invalid=useRef(false);
  const live=()=>alive.current&&!invalid.current&&getToken()===p.token&&document.visibilityState!=='hidden'&&navigator.onLine!==false;
  const reset=(keepPersonal=false)=>{
    if(!keepPersonal||p.host||invalid.current||getToken()!==p.token)personalPending.current.clear();
    epoch.current++;lock.current=false;setBusy(false);setPref(null);setOrg(null);setChecked(false);setDraft([]);setEditing(false);
    setRanked(false);setResult(null);setChoices(null);setHistory(null);setPending(null);setQuery('');setChoiceQuery('');setMessage('');
  };
  const load=async()=>{
    reset(true);if(!live())return;
    const g=epoch.current;
    try{
      if(p.host){
        const data=readOrganizationCapability(await post<unknown>(path.replace('brand-preferences','organization-brand-preferences')+'/capability',
          {organizationId:p.host.organizationId,category:p.category}),p.host,p.category);
        if(live()&&g===epoch.current&&data){
          setOrg({scope:data.scope,canEdit:data.canEdit,canBrowse:data.canBrowse});
          setPref(data.preference);setDraft([...data.preference.brands]);
        }
      }else{
        const data=readPreference(await get<unknown>(path+'?category='+encodeURIComponent(p.category)),p.category);
        if(live()&&g===epoch.current&&data){
          setPref(data);
          const retained=personalPending.current.recover(data);
          if(retained){
            setPending(retained);setDraft([...retained.brands]);setEditing(true);
            setMessage('Есть сохранение без подтверждения. Проверьте его результат перед новыми изменениями.');
          }else setDraft([...data.brands]);
        }
      }
    }catch(e){
      // Never restore a pending command without a fresh authorized read.
      if(live()&&g===epoch.current&&e instanceof ApiError&&(e.status===401||e.status===403))
        personalPending.current.clear();
    }
    finally{if(live()&&g===epoch.current)setChecked(true);}
  };
  useEffect(()=>{
    alive.current=true;
    const auth=()=>{invalid.current=true;reset();};
    const visibility=()=>{if(document.visibilityState==='hidden')reset(true);else void load();};
    const offline=()=>reset(true),online=()=>void load();
    window.addEventListener('traksos-auth-external-change',auth);
    window.addEventListener('traksos-auth-expired',auth);
    window.addEventListener('offline',offline);window.addEventListener('online',online);
    document.addEventListener('visibilitychange',visibility);
    void load();
    return()=>{alive.current=false;epoch.current++;personalPending.current.clear();window.removeEventListener('traksos-auth-external-change',auth);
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
    if(!canEdit||!live()||lock.current)return;
    const scoped=org?.scope;
    if(p.host&&!scoped)return;
    setChoices(null);setChoiceQuery(q);
    void run(async()=>{
      const input={category:p.category,query:q,page};
      const v=scoped?readOrganizationChoices(await post<unknown>('/api/shop/organization-brand-choices',{...input,scope:scoped}),scoped,p.category,page)
        :readChoices(await post<unknown>('/api/shop/brand-choices',input),p.category,page);
      if(!v)throw Error('invalid choices');return v;
    },setChoices,()=>setMessage('Не удалось получить список производителей.'));
  };
  const save=()=>{
    if(!pref||!canEdit||!live()||lock.current||(p.host&&!org))return;
    if(!p.host&&pending&&!canRetryPersonalPreference(pref,pending))return;
    let cmd=pending;
    if(!cmd){try{cmd={category:p.category,expectedVersion:pref.version,requestId:newPreferenceRequestId(),brands:[...draft],...(org?{scope:org.scope}:{})};}
      catch{setMessage('Не удалось создать защищённый идентификатор запроса.');return;}}
    const submitted=cmd;
    if(!p.host&&!personalPending.current.remember(submitted)){
      setMessage('Предыдущий запрос ещё не подтверждён.');return;
    }
    setPending(submitted);setHistory(null);setRanked(false);setResult(null);
    void run(async()=>{
      const data=submitted.scope?readOrganizationSave(await put<unknown>('/api/shop/organization-brand-preferences',submitted),{...submitted,scope:submitted.scope})
        :readSave(await put<unknown>(path,submitted),submitted);
      if(!data)throw Error('invalid acknowledgement');return data;
    },data=>{
      if(!p.host)personalPending.current.clear();
      setPref(data);setDraft([...data.brands]);setPending(null);setMessage('Настройки подтверждены сервером.');
    },
    e=>{
      if(!p.host){
        // A later rejection need not settle the outcome of an earlier request.
        // Keep the exact command until a receipt, confirmed response or explicit discard.
        setMessage('Сохранение не подтверждено. Проверьте его результат или обновите текущие настройки.');
        return;
      }
      if(e instanceof ApiError&&e.status===409){setPending(null);setMessage('Настройки изменились. Обновите список перед сохранением.');}
      else if(e instanceof ApiError&&e.status>0&&e.status<500){setPending(null);setMessage('Не удалось сохранить настройки. Проверьте список или обновите его.');}
      else setMessage('Сохранение не подтверждено. Повторите тот же запрос или обновите настройки.');
    });
  };
  const verifySave=()=>{
    if(!pending||pending.scope||p.host||!live()||lock.current)return;
    const submitted=pending;
    void run(async()=>{
      const data=readPreferenceReceipt(await post<unknown>(path+'/receipt',submitted),submitted);
      if(!data)throw Error('invalid receipt');
      return data;
    },data=>{
      if(data.status==='unresolved'){
        setMessage('Сохранение пока не подтверждено. Это не означает, что оно не выполнено. Можно проверить снова.');
        return;
      }
      personalPending.current.clear();setHistory(null);
      setPref(data.current);setDraft([...data.current.brands]);setPending(null);
      setMessage('Сервер подтвердил сохранение. Показаны текущие настройки.');
    },()=>setMessage('Не удалось проверить сохранение. Результат остаётся неизвестным.'));
  };
  const discardPersonalSave=()=>{
    if(!pending||p.host||!live()||lock.current)return;
    personalPending.current.clear();
    void load();
  };
  const loadHistory=(beforeVersion:number|null)=>{
    if(!pref||p.host||!live()||lock.current)return;
    setHistory(null);
    void run(async()=>{
      const data=readPreferenceHistory(await post<unknown>(path+'/history',{category:p.category,beforeVersion}),p.category,beforeVersion);
      if(!data)throw Error('invalid history');
      return data;
    },setHistory,()=>setMessage('Не удалось получить историю настроек.'));
  };
  const browse=(productPage:number,referencePage:number)=>{
    if(!pref||!canBrowse||!pref.brands.length||pending||!live()||lock.current||(p.host&&!org))return;
    const cmd:BrowseCommand={category:p.category,preferenceVersion:pref.version,productPage,referencePage};
    setRanked(true);setResult(null);setEditing(false);
    void run(async()=>{
      const scoped=org?.scope;
      const data=scoped?readOrganizationBrowse(await post<unknown>('/api/shop/organization-preferred-browse',{...cmd,scope:scoped}),{...cmd,scope:scoped})
        :readBrowse(await post<unknown>('/api/shop/preferred-browse',cmd),cmd);
      if(!data)throw Error('invalid browse');return data;
    },setResult,()=>{setRanked(false);setResult(null);setMessage(p.host?'Корпоративная выдача недоступна. Обновите права и настройки.':'Приоритетная выдача недоступна. Показан обычный каталог; обновите настройки.');});
  };
  if(!pref||!live())return p.host?<div className="card note" role="status">{checked?'Настройки автопарка недоступны. Выберите личный режим или обновите контекст компании.':'Проверяем права автопарка…'}</div>:<>
    {checked&&live()&&personalPending.current.hasPending()&&<section className="card stack">
      <span className="note" role="status">Не удалось обновить настройки каталога.</span>
      <button type="button" className="btn ghost small" onClick={()=>void load()}>Повторить загрузку</button>
    </section>}
    {p.children}
  </>;
  const dirty=JSON.stringify(pref.brands)!==JSON.stringify(draft);
  const edit=(next:string[])=>{if(canEdit&&!pending&&!lock.current){setDraft(next);setMessage('');}};
  const pager=(page:number,total:number,change:(n:number)=>void)=><div className="between">
    <button type="button" className="btn ghost small" disabled={busy||page===0} onClick={()=>change(page-1)}>Назад</button>
    <span className="note">Страница {page+1} · всего {total}</span>
    <button type="button" className="btn ghost small" disabled={busy||page>=1000||(page+1)*24>=total} onClick={()=>change(page+1)}>Дальше</button>
  </div>;
  return <>
    <section className="card stack" aria-label="Предпочтительные производители">
      <b>Предпочтительные производители · {p.categoryName}</b>
      <span className="note">{p.host?'Настройки автопарка · '+p.host.displayName:'Личные настройки'}. Приоритет не подтверждает совместимость и не исключает другие марки.</span>
      {p.host&&!canEdit&&<span className="note">Только чтение настроек.</span>}
      {p.host&&!canBrowse&&<span className="note">Нет подтверждённого права на корпоративную выдачу с ценами.</span>}
      <span>{pref.brands.length?pref.brands.join(' → '):'Предпочтения не заданы'}</span>
      <div className="row">
        <button type="button" className="btn ghost small" disabled={busy||!canEdit} onClick={()=>{setEditing(!editing);setRanked(false);setResult(null);}}>Настроить</button>
        <button type="button" className="btn ghost small" disabled={busy||!canBrowse||!!pending||(!ranked&&!pref.brands.length)}
          onClick={()=>{if(ranked){setRanked(false);setResult(null);}else browse(0,0);}}>{ranked?'Закрыть приоритетную выдачу':p.host?'Сначала производители автопарка':'Сначала мои производители'}</button>
        <button type="button" className="btn ghost small" disabled={busy} onClick={()=>void load()}>Обновить</button>
        {!p.host&&<button type="button" className="btn ghost small" disabled={busy}
          onClick={()=>{if(history)setHistory(null);else loadHistory(null);}}>{history?'Закрыть историю':'История настроек'}</button>}
      </div>
      {message&&<span className="note" role="status">{message}</span>}
      {pending&&!p.host&&<div className="stack">
        <span className="note">Запрос мог быть выполнен. Сброс локальной проверки не отменяет изменение на сервере.</span>
        {!canRetryPersonalPreference(pref,pending)&&<span className="note">Текущая версия изменилась: доступна проверка результата, но не повторная запись.</span>}
        <button type="button" className="btn ghost small" disabled={busy} onClick={verifySave}>Проверить сохранение</button>
        <button type="button" className="btn ghost small" disabled={busy} onClick={discardPersonalSave}>Сбросить локальную проверку и обновить</button>
      </div>}
      {history&&!p.host&&<div className="stack" aria-label="История личных настроек">
        <b>Сохранённые редакции</b>
        <span className="note">История показывает подтверждённые записи, но не определяет результат потерянного запроса без его идентификатора.</span>
        {!history.revisions.length&&<span className="note">На этой странице нет записей.</span>}
        {history.revisions.map(item=><div key={item.version} className="card stack">
          <span>Редакция {item.version} · {new Date(item.createdAt).toLocaleString('ru-RU')}</span>
          <span>{item.brands.length?item.brands.join(' → '):'Список очищен'}</span>
        </div>)}
        <div className="row">
          {history.beforeVersion!==null&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>loadHistory(null)}>К последним</button>}
          {history.nextBeforeVersion!==null&&<button type="button" className="btn ghost small" disabled={busy} onClick={()=>loadHistory(history.nextBeforeVersion)}>Более ранние</button>}
        </div>
      </div>}
      {editing&&canEdit&&<div className="stack">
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
        <button type="button" className="btn" disabled={busy||(!pending&&!dirty)||(!p.host&&!!pending&&!canRetryPersonalPreference(pref,pending))} onClick={save}>{pending?'Повторить сохранение':'Сохранить предпочтения'}</button>
      </div>}
    </section>
    {!ranked?(p.host?<span className="note">Корпоративный просмотр включается отдельно. Заказы и оплата здесь недоступны.</span>:p.children):!result?<div className="card note" role="status">Загружаем приоритетную выдачу…</div>:<div className="stack">
      <span className="note">Сначала выбранные марки, затем остальные. Наличие и цены могут изменяться между страницами.</span>
      <b>Товары</b>
      {!result.products.items.length&&<span className="note">На странице нет товаров.</span>}
      {result.products.items.map(x=><div key={x.id} className="card stack">
        <b>{x.name}</b><span className="note">{[x.brand,x.article,x.spec].filter(Boolean).join(' · ')}</span>
        {x.brand&&pref.brands.includes(x.brand)&&<span className="note">Предпочтительный производитель</span>}
        <div className="between"><b>{rub(x.price)}</b><span>{x.inStock?'В наличии':`Под заказ · от ${x.leadDays} дн.`}</span>
          {!p.host&&<button type="button" className="btn small" disabled={busy} onClick={()=>{if(live())p.add(x.id);}}>{p.cart[x.id]?`В корзине · ${p.cart[x.id]}`:'В корзину'}</button>}</div>
      </div>)}
      {pager(result.products.page,result.products.total,n=>browse(n,result.references.page))}
      <b>Справочные позиции</b><span className="note">Цена и наличие не подтверждены. Не добавляются в корзину.</span>
      {!result.references.items.length&&<span className="note">На странице нет справочных позиций.</span>}
      {result.references.items.map(x=><div key={x.id} className="card stack"><b>{x.name}</b><span className="note">{x.brand} · {x.article}</span></div>)}
      {pager(result.references.page,result.references.total,n=>browse(result.products.page,n))}
    </div>}
  </>;
}
