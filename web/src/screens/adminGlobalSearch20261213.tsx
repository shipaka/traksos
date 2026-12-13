import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {get,fmtPhone,fmtTime,getSessionEpoch,ApiError} from '../api.ts';
import {STATUS,SERVICES} from '../dict.ts';
import {useMe} from '../ui.tsx';
import {keepQueueControlVisible} from './queueControlVisibility20261211.ts';
import {keepAdminGlobalSearch,readAdminGlobalSearch} from './adminGlobalSearchMemory20261213.ts';

const roles:Record<string,string>={
  client:'Клиент',owner:'Владелец автопарка',driver:'Водитель',master:'Мастер',tow:'Эвакуатор',
  service:'Сервис / рембаза',master_service:'Мастер и СТО',insurer:'Страховой партнёр',
  inspection_operator:'Оператор техосмотра',courier:'Курьер',moderator:'Модератор',admin:'Администратор',
};
type Person={id:string;name:string|null;company_name:string|null;phone:string;roles:string[];status:string;kind?:string;verification?:string};
type Order={id:string;number:number;service:string;status:string;created_at:string};
type Result={users:Person[];orders:Order[];usersTotal:number;offset:number;pageSize:number};
type Target={query:string;offset:number};
type State={target:Target;data?:Result;error?:string};

export function AdminGlobalSearch(){
  const {me}=useMe();
  if(!me?.roles.includes('admin'))return null;
  const scope=me.id+':'+getSessionEpoch();
  return <SearchSession key={scope} scope={scope}/>;
}
function SearchSession({scope}:{scope:string}){
  const [restored]=useState(()=>readAdminGlobalSearch(scope));
  const [q,setQ]=useState(restored?.query??'');
  const [state,setState]=useState<State|null>(null);
  const seq=useRef(0),epoch=useRef(getSessionEpoch());
  const returnTo=useRef(restored?.href??null);
  const resultHost=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null),returnStatus=useRef<HTMLParagraphElement>(null);
  const wantsPageFocus=useRef(false);
  const dirty=!!state&&q.trim()!==state.target.query;
  const res=state?.data;
  const pending=!!state&&!res&&!state.error;
  const error=state?.error;
  const search=async(target:Target)=>{
    const current=++seq.current;
    setState({target});
    try{
      const data=await get<Result>('/api/admin/search?q='+encodeURIComponent(target.query)+(target.offset?'&offset='+target.offset:''));
      if(current===seq.current&&epoch.current===getSessionEpoch())setState({target,data});
    }catch(e){
      if(current===seq.current&&epoch.current===getSessionEpoch())setState({target,error:e instanceof ApiError?e.message:'Не удалось получить результаты поиска'});
    }
  };
  useEffect(()=>{
    const reset=()=>{seq.current++;returnTo.current=null;wantsPageFocus.current=false;setQ('');setState(null);};
    window.addEventListener('traksos-auth-session-change',reset);
    if(restored)void search({query:restored.query,offset:restored.offset});
    return()=>{seq.current++;window.removeEventListener('traksos-auth-session-change',reset);};
  },[restored]);
  useLayoutEffect(()=>{
    if(!res||(!returnTo.current&&!wantsPageFocus.current))return;
    const href=returnTo.current, allow=document.activeElement===document.body||document.activeElement===input.current;
    returnTo.current=null;wantsPageFocus.current=false;
    if(!allow)return;
    const row=href?Array.from(resultHost.current?.querySelectorAll<HTMLAnchorElement>('a')??[]).find(a=>a.getAttribute('href')===href):null;
    const target=row??returnStatus.current;
    if(target){target.focus();keepQueueControlVisible(target);}
  },[res]);
  const remember=(href:string)=>{
    if(!state?.data)return;
    keepAdminGlobalSearch(scope,state.target.query,state.target.offset,href);
  };
  const page=(offset:number)=>{
    if(!state||pending)return;
    wantsPageFocus.current=true;
    void search({query:state.target.query,offset});
  };
  const missing=!!restored&&!!res&&res.offset===restored.offset&&state.target.query===restored.query&&
    !res.users.some(x=>'#/admin/user/'+x.id===restored.href)&&!res.orders.some(x=>'#/order/'+x.id===restored.href);
  return (
    <div className="stack admin-global-search">
      <form className="compose" onSubmit={(e)=>{
        e.preventDefault();if(q.trim().length<2||pending)return;
        returnTo.current=null;wantsPageFocus.current=false;void search({query:q.trim(),offset:0});
      }}>
        <input ref={input} className="field" autoFocus aria-label="Поиск людей и заявок" placeholder="Телефон, имя, компания, № заявки, госномер" value={q}
          onChange={e=>{returnTo.current=null;wantsPageFocus.current=false;setQ(e.target.value);}} />
        <button className="btn small" disabled={pending||q.trim().length<2}>Найти</button>
      </form>
      {dirty&&<p className="note" role="status">Введите новый запрос и нажмите «Найти». {res?'Ниже результаты предыдущего запроса.':''}</p>}
      {pending&&<p className="note" role="status">Ищем по запросу «{state.target.query}»…</p>}
      {error&&<div className="card stack" role="alert">
        <b>Поиск по запросу «{state.target.query}» не выполнен</b><span>{error}</span>
        <button className="btn ghost small" onClick={()=>void search(state.target)}>Повторить поиск</button>
      </div>}
      {res&&<div className="stack" ref={resultHost}>
        <p className="note" role="status" tabIndex={-1} ref={returnStatus}>Результаты по запросу «{state.target.query}».
          {res.usersTotal>0&&<> Пользователи: {res.users.length===1 ? `${res.offset+1} из ${res.usersTotal}` : res.users.length ? `${res.offset+1}–${res.offset+res.users.length} из ${res.usersTotal}` : `всего ${res.usersTotal}`}.</>}
          {missing&&' Ранее открытая карточка больше не в этой выдаче.'}</p>
        {!res.users.length&&!res.orders.length&&res.offset===0&&<div className="empty">Ничего не нашлось</div>}
        {res.offset>0&&!res.users.length&&<p role="status">На этой странице больше нет пользователей. Вернитесь к предыдущей.</p>}
        {res.orders.map(o=>{
          const href='#/order/'+o.id;
          return <a key={o.id} href={href} className="card admin-search-order" onClick={()=>remember(href)}>
            <b>Заявка №{o.number} · {SERVICES[o.service]?.name}</b>
            <span className="note">{STATUS[o.status]?.name} · {fmtTime(o.created_at)}</span>
          </a>;
        })}
        {!!res.users.length&&<div className="rows">{res.users.map(u=>{
          const href='#/admin/user/'+u.id;
          return <a key={u.id} href={href} className={'list-item admin-search-person'+(u.status==='blocked'?' admin-search-person-blocked':'')} onClick={()=>remember(href)}>
            <div className="stack admin-search-person-copy">
              <b>{u.name??'Без имени'}{u.company_name ? ` · ${u.company_name}` : ''}</b>
              <span className="note">{fmtPhone(u.phone)} · {u.roles.map(r=>roles[r]??'Другая роль').join(', ')}{u.kind ? ` · проверка: ${u.verification}` : ''}</span>
            </div>
            {u.status==='blocked'?<span className="pill bad">Заблокирован</span>:<span className="note" aria-hidden="true">→</span>}
          </a>;
        })}</div>}
        {(res.offset>0||res.offset+res.users.length<res.usersTotal)&&<nav className="row" aria-label="Страницы пользователей в поиске">
          <button type="button" className="btn ghost small" disabled={res.offset===0} onClick={()=>page(Math.max(0,res.offset-res.pageSize))}>Предыдущая</button>
          <button type="button" className="btn ghost small" disabled={res.offset+res.users.length>=res.usersTotal||!res.users.length} onClick={()=>page(res.offset+res.pageSize)}>Следующая</button>
        </nav>}
      </div>}
      {!state&&<span className="note">Карточка человека: профиль и персональная цена, заявки, машины, баланс исполнителя, отзывы, платежи и возвраты, журнал.</span>}
    </div>
  );
}
