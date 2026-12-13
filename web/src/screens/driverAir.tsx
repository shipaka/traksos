import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ApiError, get, getSessionEpoch, post } from '../api.ts';
import { Back, useMe } from '../ui.tsx';

type Message = { id:string; author:string; body:string; isBot:boolean; createdAt:string };
type Air = { messages:Message[]; botEnabled:boolean; canModerate:boolean; canConfigure:boolean; canPost:boolean; publicForDrivers:boolean };

type Attempt={requestId:string;body:string};
type Receipt={state:'sent';supportSuggested:boolean}|{state:'missing'};
type Recovery={attempt:Attempt;state:'checking'|'missing'|'uncertain'};
type ReadingAnchor={id:string;offset:number;scroll:number;nearby:string[]};
function sendKey(){
  // getRandomValues is available in older supported browser/WebView builds.
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
  const x=Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  return x.slice(0,8)+'-'+x.slice(8,12)+'-'+x.slice(12,16)+'-'+x.slice(16,20)+'-'+x.slice(20);
}
function readingAnchor(log:HTMLDivElement):ReadingAnchor|null{
  const top=log.getBoundingClientRect().top;
  const nodes=Array.from(log.querySelectorAll<HTMLElement>('[data-air-id]'));
  const position=nodes.findIndex(e=>e.getBoundingClientRect().bottom>=top+1);
  if(position<0)return null;
  const row=nodes[position];
  // Prefer the next surviving row at the same reading position, then a
  // preceding row if moderation/removal trimmed the end of the snapshot.
  const nearby=[...nodes.slice(position+1),...nodes.slice(0,position).reverse()].map(e=>e.dataset.airId!);
  return {id:row.dataset.airId!,offset:row.getBoundingClientRect().top-top,scroll:log.scrollTop,nearby};
}

export function DriverAir() {
  const { me } = useMe();
  const isStaff = !!me?.roles.some(r=>r==='admin'||r==='moderator');
  const ownerOrDriver = !!me?.roles.some(r=>r==='client'||r==='driver') &&
    !me?.roles.some(r=>['master','tow','service','insurer','inspection_operator','admin','moderator'].includes(r));
  if (!(ownerOrDriver || isStaff)) return <main><Back to="" /><h1>Эфир водителей</h1>
    <p>Писать в общем эфире могут только водители и владельцы автопарков. Сотрудникам доступна модерация.</p></main>;
  // A→B can preserve the same permission boolean. A keyed room unmounts every
  // previous draft, moderator permission, support hint and in-flight response.
  return <AirRoom key={me!.id+':'+[...me!.roles].sort().join(',')} />;
}

function AirRoom() {
  const [air,setAir] = useState<Air|null>(null);
  const [loading,setLoading] = useState(true);
  const [text,setText] = useState('');
  const [error,setError] = useState('');
  const [actionError,setActionError] = useState('');
  const [posting,setPosting] = useState(false);
  const inFlight = useRef(false);
  const snapshotGeneration = useRef(0);
  const [supportHint,setSupportHint] = useState(false);
  const [refresh,setRefresh] = useState(0);
  const logRef = useRef<HTMLDivElement>(null);
  const keepAtBottom = useRef(true);
  const lastTailId = useRef<string|null>(null);
  const anchor = useRef<ReadingAnchor|null>(null);
  const [readingHint,setReadingHint]=useState(false);
  const [recovery,setRecovery]=useState<Recovery|null>(null);
  const [sendNotice,setSendNotice]=useState('');
  const composer=useRef<HTMLTextAreaElement>(null);
  const sendState=useRef<HTMLDivElement>(null);
  const focusComposer=useRef(false);
  const alive=useRef(true);
  useEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false;};
  },[]);
  useLayoutEffect(()=>{
    if(!air?.canPost||posting||recovery||!focusComposer.current)return;
    focusComposer.current=false;
    const a=document.activeElement;
    if(a===document.body||composer.current?.form?.contains(a)||sendState.current?.contains(a))composer.current?.focus({preventScroll:true});
  },[air,posting,recovery]);

  useEffect(()=>{
    let live=true;
    let latestRequest=0;
    let pending=false;
    const invalidateRead=()=>{++latestRequest;pending=false;};
    const generation=snapshotGeneration.current;
    const current=()=>live && generation===snapshotGeneration.current;
    // On explicit refresh or after a POST, never keep displaying an old
    // snapshot as though its permissions and messages are still current.
    setAir(null);
    setLoading(true);
    setError('');
    const load=async()=>{
      if(!current() || pending || inFlight.current || document.visibilityState!=='visible' || !navigator.onLine)return;
      const request=++latestRequest;
      pending=true;
      setLoading(true);
      try {
        const result=await get<Air>('/api/air/messages');
        if(current() && request===latestRequest) {setAir(result);setError('');}
      } catch(e:any) {
        if(current() && request===latestRequest) {
          setAir(null);
          setError(e?.message||'Не удалось открыть эфир');
        }
      } finally {
        if(current() && request===latestRequest) {pending=false;setLoading(false);}
      }
    };
    // Do not supersede a healthy pending read on every timer tick: on a
    // slow network that can prevent any response from ever being displayed.
    // Visibility/offline invalidation still allows an immediate fresh read.
    const timer=setInterval(()=>{
      if(document.visibilityState==='visible' && navigator.onLine) void load();
    },12000);
    const online=()=>void load();
    const visibility=()=>{
      if(!current())return;
      // A response started before suspension must not restore an old snapshot.
      invalidateRead();
      if(document.visibilityState==='visible') {
        if(navigator.onLine) void load();
        else offline();
      } else {
        setAir(null);setLoading(false);
      }
    };
    const offline=()=>{
      if(!current())return;
      invalidateRead();
      setAir(null);setLoading(false);
      setError('Нет связи с сервером. Проверь интернет и повтори загрузку.');
    };
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('online',online);
    window.addEventListener('offline',offline);
    if(!navigator.onLine) offline();
    else if(document.visibilityState==='visible') void load();
    else setLoading(false);
    return ()=>{
      live=false;clearInterval(timer);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('online',online);
      window.removeEventListener('offline',offline);
    };
  },[refresh]);
  useLayoutEffect(()=>{
    // When the list temporarily disappears, the browser clamps scrollTop.
    // Keep the last real row and its offset instead of treating that as a scroll.
    if(!air){lastTailId.current=null;return;}
    const log=logRef.current;
    if(!log)return;
    const tailId=air.messages[air.messages.length-1]?.id??null;
    const changedTail=tailId!==lastTailId.current;
    lastTailId.current=tailId;
    if(keepAtBottom.current){
      if(changedTail)log.scrollTop=log.scrollHeight;
      return;
    }
    const saved=anchor.current;
    if(!saved)return;
    const rows=new Map(Array.from(log.querySelectorAll<HTMLElement>('[data-air-id]')).map(el=>[el.dataset.airId,el]));
    const exact=rows.get(saved.id);
    const target=exact||saved.nearby.map(id=>rows.get(id)).find(Boolean);
    if(target)log.scrollTop+=target.getBoundingClientRect().top-log.getBoundingClientRect().top-saved.offset;
    else log.scrollTop=saved.scroll;
    if(!exact)setReadingHint(true);
    anchor.current=readingAnchor(log)||saved;
  },[air]);

  // A lost write response may still mean the server committed the action.
  // Invalidate all pending polls before releasing the synchronous write lock;
  // never allow another action on the old moderation/permission snapshot.
  const reconcileAfterWrite=()=>{
    ++snapshotGeneration.current;
    setAir(null);setLoading(true);setRefresh(n=>n+1);
    inFlight.current=false;setPosting(false);
  };
  const runSend=async(attempt:Attempt,method:'submit'|'check')=>{
    if(inFlight.current||(!air?.canPost&&method==='submit'))return;
    const epoch=getSessionEpoch();
    const current=()=>alive.current&&getSessionEpoch()===epoch;
    const restoreFocus=document.activeElement===document.body||!!composer.current?.form?.contains(document.activeElement)||!!sendState.current?.contains(document.activeElement);
    const confirm=(supportSuggested:boolean)=>{
      setText('');setRecovery(null);setActionError('');
      setSupportHint(supportSuggested);setSendNotice('Отправлено');
      if(restoreFocus)focusComposer.current=true;
    };
    const check=async()=>{
      setRecovery({attempt,state:'checking'});
      setSendNotice('Проверяем отправку…');
      try{
        const result=await get<Receipt>('/api/air/send-receipts/'+encodeURIComponent(attempt.requestId));
        if(!current())return;
        if(result?.state==='sent')confirm(result.supportSuggested===true);
        else if(result?.state==='missing'){
          setRecovery({attempt,state:'missing'});
          setSendNotice('Подтверждения пока нет. Можно проверить ещё раз или повторить ту же попытку.');
        }else throw new Error('receipt unavailable');
      }catch{
        if(current()){
          setRecovery({attempt,state:'uncertain'});
          setSendNotice('Не удалось проверить отправку. Текст сохранён, повтор автоматически не выполняется.');
        }
      }
    };
    inFlight.current=true;setPosting(true);setActionError('');setSupportHint(false);setSendNotice('');
    try{
      if(method==='check'){await check();return;}
      try{
        const result=await post<{supportSuggested:boolean}>('/api/air/messages',attempt);
        if(!current())return;
        if(!result||typeof result.supportSuggested!=='boolean')await check();
        else confirm(result.supportSuggested);
      }catch(e:unknown){
        if(!current())return;
        if(e instanceof ApiError&&e.status>=400&&e.status<500&&e.status!==408){
          setRecovery(null);setActionError(e.message);
        }else await check();
      }
    }finally{
      if(current()){
        if(method==='check'){inFlight.current=false;setPosting(false);}
        else reconcileAfterWrite();
      }
    }
  };
  const submit=()=>{
    if(!air?.canPost||inFlight.current||recovery||!text.trim())return;
    void runSend({requestId:sendKey(),body:text.trim()},'submit');
  };
  const switchBot=async()=>{
    if(!air?.canConfigure||inFlight.current)return;
    inFlight.current=true;setPosting(true);setActionError('');
    try {await post('/api/admin/air/bot',{enabled:!air.botEnabled});}
    catch(e:any){setActionError(e?.message||'Не удалось изменить настройку');}
    finally{reconcileAfterWrite();}
  };
  const hide=async(id:string)=>{
    if(!air?.canModerate||inFlight.current||!window.confirm('Скрыть это сообщение из общего эфира?'))return;
    inFlight.current=true;setPosting(true);setActionError('');
    try {await post('/api/admin/air/messages/'+encodeURIComponent(id)+'/hide');}
    catch(e:any){setActionError(e?.message||'Не удалось скрыть сообщение');}
    finally{reconcileAfterWrite();}
  };
  return <main className="stack" style={{maxWidth:840}}>
    <Back to="" />
    <div className="between" style={{gap:12,flexWrap:'wrap'}}>
      <div><h1>Эфир TrakSOS</h1><p className="sub">Общий текстовый чат водителей и владельцев автопарков. Маршруты, жизнь в рейсе, полезный опыт и общение.</p></div>
      <a className="btn ghost small" href="#/support/new">Личное обращение</a>
    </div>
    <div className="card flat">
      <p className="note">Это публичная переписка для зарегистрированных участников. Не отправляй в эфир телефоны, VIN, номера документов, личные данные и подробности заявок. Для жалоб и обращений к сотрудникам используй личную поддержку.</p>
      {air?.canConfigure && <label className="note" style={{display:'flex',alignItems:'center',gap:8}}>
        <input type="checkbox" checked={air.botEnabled} disabled={posting} onChange={()=>void switchBot()} />
        Разрешить редкие дружелюбные реплики TrakBot в эфире
      </label>}
      {air && !air.botEnabled && <span className="note">Самостоятельные сообщения TrakBot сейчас выключены. При вызове модератора или админа он подскажет, как оформить обращение приватно.</span>}
    </div>
    <section className="card" aria-label="Общий эфир водителей">
      <div ref={logRef} role="log" aria-label="Сообщения эфира" aria-live="polite"
        onScroll={event=>{
          if(!air)return; // An empty placeholder is not a user scroll intent.
          const el=event.currentTarget;
          keepAtBottom.current=el.scrollHeight-el.scrollTop-el.clientHeight<96;
          if(!keepAtBottom.current)anchor.current=readingAnchor(el);
        }}
        style={{height:'min(53vh,520px)',minHeight:260,overflowY:'auto'}}>
        {!air && <div className="empty">{loading ? 'Загружаю сообщения…' : 'Сообщения пока недоступны.'}</div>}
        {air && !air.messages.length && <div className="empty">{air.canPost ? 'Эфир открыт. Начни разговор — например, расскажи, как проходит рейс.' : 'Сообщений пока нет.'}</div>}
        {air?.messages.map(item=><div key={item.id} data-air-id={item.id} className="card flat" style={{margin:'8px 0',padding:12}}>
          <div className="between" style={{gap:10}}>
            <b>{item.author}</b>
            <span className="note">{new Date(item.createdAt).toLocaleString('ru-RU',{hour:'2-digit',minute:'2-digit',day:'numeric',month:'short'})}</span>
          </div>
          <div style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere',marginTop:5}}>{item.body}</div>
          {item.isBot && /личн(?:ом|ое) обращени|личную поддержку|личной поддержке/i.test(item.body) &&
            <a className="btn ghost small" style={{marginTop:8}} href="#/support/new">Описать вопрос приватно</a>}
          {air?.canModerate && <button className="btn ghost small" type="button" disabled={posting}
            style={{marginTop:8}} onClick={()=>void hide(item.id)}>Скрыть</button>}
        </div>)}

      </div>
      {readingHint&&<p className="note" role="status">Прежняя реплика недоступна. Показываем ближайшее доступное место в ленте.</p>}
      {error && <div className="stack" role="alert">
        <p className="note">{error}</p>
        <button className="btn ghost small" type="button" disabled={loading}
          onClick={()=>setRefresh(n=>n+1)}>Повторить загрузку эфира</button>
      </div>}
      {actionError && <p className="note" role="alert">{actionError}</p>}
      {supportHint && <div className="card flat">
        <b>TrakBot уточняет обращение</b>
        <p className="note">Проблема по заявке, поведению участника или работе сервиса? Напиши подробности в личной поддержке. Это не создаст обращение до твоего подтверждения.</p>
        <a className="btn ghost" href="#/support/new">Перейти к обращению</a>
      </div>}
      {air?.canPost ? <form className="driver-air-composer" onSubmit={e=>{e.preventDefault();submit();}}>
        <textarea ref={composer} className="field" rows={2} value={text} maxLength={400} disabled={!air?.canPost||posting}
          readOnly={!!recovery} onChange={e=>setText(e.target.value)} aria-label="Сообщение в эфир"
          placeholder="Напиши водителям…" />
        <button className="btn" type="submit" disabled={!air?.canPost||posting||!!recovery||!text.trim()}>Отправить</button>
      </form> : air ? <p className="note">Режим наблюдения: писать в эфир могут только водители и владельцы автопарков. Модераторы и администраторы могут скрывать нарушения.</p> : null}
      {(sendNotice||recovery)&&(air?.canPost||!air)&&<div ref={sendState} className="driver-air-send-state">
          <p role="status" aria-atomic="true" className="note">{sendNotice}</p>
          {recovery&&recovery.state!=='checking'&&<div className="row">
            <button type="button" className="btn ghost small" disabled={posting} onClick={()=>void runSend(recovery.attempt,'check')}>Проверить отправку</button>
            {recovery.state==='missing'&&<>
              <button type="button" className="btn ghost small" disabled={!air?.canPost||posting} onClick={()=>void runSend(recovery.attempt,'submit')}>Повторить ту же попытку</button>
              <button type="button" className="btn ghost small" disabled={posting} onClick={()=>{
                focusComposer.current=true;setRecovery(null);setSendNotice('Текст сохранён. Предыдущая отправка не подтверждена.');
              }}>Редактировать текст</button>
            </>}
          </div>}
        </div>}

      {air?.canPost && <p className="note">Для вызова помощи напиши @модератор или @админ. TrakBot уточнит, как оформить вопрос без раскрытия деталей в публичном чате.</p>}
    </section>
  </main>;
}
