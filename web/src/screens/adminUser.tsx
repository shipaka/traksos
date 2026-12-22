// Карточка пользователя для администратора: всё о человеке и все действия над ним — по разделам.

import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import { MiniSubscriptionAdmin } from './miniCabinet.tsx';
import { get, post, rub, fmtPhone, fmtTime, getSessionEpoch, ApiError } from '../api.ts';
import { STATUS, SERVICES, LINE } from '../dict.ts';
import {useAction,useMe,Back,RubInput,go} from '../ui.tsx';
import {useAdminScopedResource} from '../adminScopedResource20261124.ts';
import {readBonusPending,makeBonusPending,keepBonusPending,clearBonusPending,type BonusPending} from './adminBonusPending20261214.ts';

const ROLE_NAMES: Record<string, string> = {
  client: 'Клиент', driver: 'Водитель', master: 'Мастер', tow: 'Эвакуатор', service: 'Сервис / рембаза', insurer: 'Страховой партнёр', inspection_operator: 'Оператор техосмотра', moderator: 'Модератор', admin: 'Админ',
};
const TABS = [
  ['profile', 'Профиль и цена'], ['orders', 'Заявки'], ['cars', 'Машины'], ['performer', 'Исполнитель'],
  ['reviews', 'Отзывы'], ['payments', 'Платежи'], ['log', 'Журнал'],
] as const;
type Tab = (typeof TABS)[number][0];

type FeeOperation={requested:number|null;phase:'writing'|'checking'|'unverified'|'read';ack:boolean;observed?:number|null};
type FeeControls={operation:FeeOperation|null;error:string;save:(pct:number|null,reason:string)=>Promise<void>;read:()=>Promise<void>;release:()=>void};
const validFeeValue=(v:unknown):v is number|null=>v===null||(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=30);
const feeLabel=(v:number|null)=>v===null?'Общий сбор площадки':v+'%';

export function AdminUser({ id }: { id: string }) {
  const {me}=useMe();
  const admin=!!me?.roles.includes('admin');
  const epoch=getSessionEpoch();
  const scope=JSON.stringify([me?.id??null,epoch,id,admin]);
  return <AdminUserForSession key={scope} id={id} scope={scope} admin={admin} epoch={epoch}/>;
}
function AdminUserForSession({id,scope,admin,epoch}:{id:string;scope:string;admin:boolean;epoch:number}){
  const path='/api/admin/users/'+encodeURIComponent(id);
  const card=useAdminScopedResource<any>(path,scope,admin);
  const [operation,setOperation]=useState<FeeOperation|null>(null);
  const [feeError,setFeeError]=useState('');
  // The card GET deliberately clears private data during refresh. Keep only the
  // confirmed outcome in this actor/epoch/target-keyed parent, not ProfileTab.
  const [bonusNotice,setBonusNotice]=useState('');
  const lock=useRef(false);
  const mounted=useRef(false);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  const current=()=>mounted.current&&admin&&getSessionEpoch()===epoch;
  async function reconcile(op:FeeOperation){
    if(!current())return;
    setOperation({...op,phase:'checking',observed:undefined});setFeeError('');
    try{
      const latest=await get<any>(path);
      if(!current())return;
      if(latest?.user?.id!==id||!validFeeValue(latest?.pricing?.feePctOverride)||!Array.isArray(latest?.audit))
        throw Error('Неполная карточка или ответ другого пользователя');
      setOperation({...op,phase:'read',observed:latest.pricing.feePctOverride});
      // Refreshing can unmount ProfileTab. The pending guard belongs to this
      // account/user session and therefore survives profile-tab/card reload.
      card.reload();
    }catch(error){
      if(current()){setOperation({...op,phase:'unverified'});setFeeError(error instanceof Error?error.message:'Не удалось сверить текущий сбор');}
    }
  }
  async function save(pct:number|null,reason:string){
    if(!current()||lock.current||operation||card.loading||card.error||card.data?.user?.id!==id||
       !validFeeValue(pct)||reason.trim().length<3||reason.trim().length>300)return;
    if(!window.confirm('Изменить сервисный сбор этого пользователя на «'+feeLabel(pct)+'»?'))return;
    lock.current=true;setFeeError('');
    let op:FeeOperation={requested:pct,phase:'writing',ack:false};setOperation(op);
    try{
      try{
        const result=await post<any>(path+'/fee',{pct,reason:reason.trim()});
        if(!current())return;
        op={...op,ack:result?.ok===true&&result.feePct===pct};
      }catch(error){
        if(!current())return;
        if(error instanceof ApiError&&error.status===400){
          setOperation(null);setFeeError(error.message||'Сервер отклонил изменение');return;
        }
      }
      await reconcile(op);
    }finally{lock.current=false;}
  }
  async function read(){
    if(!current()||lock.current||!operation||operation.phase==='writing'||operation.phase==='checking')return;
    lock.current=true;try{await reconcile(operation);}finally{lock.current=false;}
  }
  function release(){
    if(!current()||lock.current||operation?.phase!=='read'||card.loading||card.error||
      card.data?.user?.id!==id||card.data?.pricing?.feePctOverride!==operation.observed)return;
    if(!window.confirm('Вы сверили текущий сбор и журнал? Это не доказывает авторство записи при потерянном ответе. Разрешить новое изменение?'))return;
    setOperation(null);setFeeError('');
  }
  const feeControls:FeeControls={operation,error:feeError,save,read,release};
  const [tab,setTab]=useState<Tab>('profile');
  useEffect(()=>setTab('profile'),[scope]);
  if(!admin)return <main><Back to="admin"/>
    <div className="card" role="alert">Карточки пользователей доступны только администратору.</div>
  </main>;
  if(!card.data?.user||!Array.isArray(card.data.user.roles)||!card.data.pricing||
    !Array.isArray(card.data.asClient)||!Array.isArray(card.data.vehicles)||
    !Array.isArray(card.data.sessions))
    return <main><Back to="admin"/>
      <div className="card stack" role={card.error||card.data?'alert':'status'}>
        {card.error?'Не удалось загрузить пользователя: '+card.error:
          card.data?'Карточка пользователя получена не полностью. Действия недоступны.':
          'Загружаем карточку пользователя…'}
        <button type="button" className="btn ghost small" onClick={card.reload}>
          Повторить загрузку карточки
        </button>
      </div>
    </main>;
  const c=card.data;
  const u=c.user;
  const tabs = TABS.filter(([k]) => k !== 'performer' || c.performer);
  return (
    <main>
      <Back to="admin" />
      <div>
        <h1>{u.name ?? 'Без имени'}</h1>
        <div className="sub">{fmtPhone(u.phone)} · {u.roles.map((r: string) => ROLE_NAMES[r] ?? r).join(', ')} · с {new Date(u.created_at).toLocaleDateString('ru-RU')}</div>
      </div>
      <div className="row">
        {u.status === 'blocked' && <span className="pill bad">Заблокирован</span>}
        {u.rating && <span className="pill">★ {u.rating.toFixed(2)} · {u.rating_count}</span>}
        {c.pricing.feePctOverride != null && <span className="pill accent">Сбор {c.pricing.feePctOverride}%</span>}
        {c.pricing.bonus > 0 && <span className="pill good">Бонусы {rub(c.pricing.bonus)}</span>}
        {c.performer && <span className="pill">{LINE[c.performer.line_status]}</span>}
      </div>
      <div className="scroll-x">{tabs.map(([k, n]) => <button key={k} className="chip" aria-pressed={tab === k} onClick={() => setTab(k)}>{n}</button>)}</div>
      {tab==='profile'&&<><ProfileTab key={scope+':profile'} c={c} reload={card.reload} feeControls={feeControls} bonusNotice={bonusNotice} setBonusNotice={setBonusNotice}/><MiniSubscriptionAdmin key={scope+':mini'} id={id}/></>}
      {tab === 'orders' && <OrdersTab key={scope+':orders'} c={c} />}
      {tab === 'cars' && <CarsTab c={c} />}
      {tab==='performer'&&c.performer&&<PerformerTab key={scope+':performer'} c={c} reload={card.reload}/>}
      {tab==='reviews'&&<ReviewsTab key={scope+':reviews'} c={c} reload={card.reload}/>}
      {tab==='payments'&&<PaymentsTab key={scope+':payments'} c={c} reload={card.reload}/>}
      {tab === 'log' && <LogTab c={c} />}
    </main>
  );
}

function ProfileTab({ c, reload, feeControls,bonusNotice,setBonusNotice }: { c: any; reload: () => void;feeControls:FeeControls;bonusNotice:string;setBonusNotice:(notice:string)=>void }) {
  const { busy, run } = useAction();
  const u = c.user;
  const [roles, setRoles] = useState<string[]>(u.roles);
  const [fee, setFee] = useState<string>(c.pricing.feePctOverride == null ? '' : String(c.pricing.feePctOverride));
  const [feeReason, setFeeReason] = useState('');
  const [bonus, setBonus] = useState<number | null>(null);
  const [bonusReason, setBonusReason] = useState('');
  const {me}=useMe();
  const bonusScope=JSON.stringify([me?.id??null,u.id]);
  const [pendingBonus,setPendingBonus]=useState<BonusPending|null>(()=>{try{return readBonusPending(bonusScope);}catch{return null;}});
  const [bonusBusy,setBonusBusy]=useState(false),[bonusRetry,setBonusRetry]=useState(false);
  const [bonusError,setBonusError]=useState('');
  const bonusLock=useRef(false),bonusMounted=useRef(false);
  useEffect(()=>{bonusMounted.current=true;return()=>{bonusMounted.current=false;};},[]);
  const bonusPath='/api/admin/users/'+encodeURIComponent(u.id)+'/bonus';
  const [blockReason, setBlockReason] = useState('');
  const [profileError,setProfileError]=useState('');
  const [resetFee,setResetFee]=useState(false);
  const normalizedFee=fee.trim().replace(',','.');
  const parsedFee=resetFee?null:Number(normalizedFee);
  const validFee=resetFee||(/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(normalizedFee)&&validFeeValue(parsedFee));
  const feeBlocked=busy||!!feeControls.operation;
  const op=feeControls.operation;
  const verified=op?.phase==='read'&&c.pricing.feePctOverride===op.observed;
  const validFeeReason=feeReason.trim().length>=3&&feeReason.trim().length<=300;
  const validBonus=bonus!==null&&Number.isSafeInteger(bonus)&&bonus>0&&bonus<=2147483647;
  const bonusEnabled=!!me?.roles.includes('admin')&&!busy&&!bonusBusy&&(!pendingBonus||bonusRetry)&&validBonus&&bonusReason.trim().length>=3&&bonusReason.trim().length<=300;
  function bonusCurrent(epoch:number){return bonusMounted.current&&getSessionEpoch()===epoch;}
  function finishBonus(p:BonusPending){
    clearBonusPending(bonusScope,p.requestId);
    setPendingBonus(null);setBonusRetry(false);setBonus(null);setBonusReason('');
    setBonusError('');setBonusNotice('Операция подтверждена сервером.');reload();
  }
  async function reconcileBonus(p:BonusPending,epoch:number){
    try{
      const data=await get<{receipt:{ok:boolean;balance:number}|null}>(bonusPath+'/receipts/'+encodeURIComponent(p.requestId));
      if(!bonusCurrent(epoch))return;
      if(data?.receipt?.ok===true&&Number.isSafeInteger(data.receipt.balance)){finishBonus(p);return;}
      if(data&&data.receipt===null){
        setBonusRetry(true);
        setBonusError('Квитанции пока нет. Для безопасного повтора введите прежние данные; номер операции останется тем же.');
      }else throw Error('Неполный ответ квитанции');
    }catch{
      if(bonusCurrent(epoch)){setBonusRetry(false);setBonusError('Не удалось проверить квитанцию. Повторите только чтение.');}
    }
  }
  async function checkBonus(){
    if(!me?.roles.includes('admin')||bonusLock.current||busy)return;
    const epoch=getSessionEpoch();bonusLock.current=true;setBonusBusy(true);setBonusRetry(false);setBonusNotice('');
    try{
      const p=readBonusPending(bonusScope);
      if(!p)throw Error('Номер операции не найден. Обновите карточку пользователя.');
      setPendingBonus(p);await reconcileBonus(p,epoch);
    }catch(error){if(bonusCurrent(epoch))setBonusError(error instanceof Error?error.message:'Не удалось проверить квитанцию');}
    finally{bonusLock.current=false;if(bonusCurrent(epoch))setBonusBusy(false);}
  }
  async function submitBonus(amount:number){
    if(!bonusEnabled||bonusLock.current)return;
    const reason=bonusReason.trim(),epoch=getSessionEpoch();
    if(!window.confirm(pendingBonus?'Повторить исходную операцию с тем же номером?':'Подтвердить изменение баллов пользователя на '+rub(amount)+'?'))return;
    bonusLock.current=true;setBonusBusy(true);setBonusNotice('');setBonusError('');
    try{
      const previous=readBonusPending(bonusScope);
      if(previous&&(!pendingBonus||previous.requestId!==pendingBonus.requestId||!bonusRetry)){
        setPendingBonus(previous);setBonusRetry(false);
        setBonusError('Сначала проверьте квитанцию прежней операции.');return;
      }
      const p=await makeBonusPending([u.id,amount,reason],previous);
      if(!bonusCurrent(epoch))return;
      keepBonusPending(bonusScope,p);setPendingBonus(p);setBonusRetry(false);
      let result:{ok:boolean;balance:number}|null=null;
      try{result=await post<{ok:boolean;balance:number}>(bonusPath,{amount,reason,requestId:p.requestId});}
      catch(error){
        if(!bonusCurrent(epoch))return;
        if(!previous&&error instanceof ApiError&&error.status===400&&['bad_amount','bad_reason'].includes(error.code)){
          clearBonusPending(bonusScope,p.requestId);setPendingBonus(null);
          setBonusError(error.message||'Операция отклонена');return;
        }
      }
      if(!bonusCurrent(epoch))return;
      if(result?.ok===true&&Number.isSafeInteger(result.balance))finishBonus(p);
      else await reconcileBonus(p,epoch);
    }catch(error){if(bonusCurrent(epoch))setBonusError(error instanceof Error?error.message:'Не удалось подготовить безопасную операцию.');}
    finally{bonusLock.current=false;if(bonusCurrent(epoch))setBonusBusy(false);}
  }
  const act=(fn:()=>Promise<unknown>,message:string,confirmation?:string)=>{
    if(confirmation&&!window.confirm(confirmation))return;
    setProfileError('');
    return run(fn,message).then(result=>{
      if(result)reload();
      else setProfileError('Изменение не подтверждено. Сверьте историю пользователя перед повтором.');
    });
  };

  return (
    <div className="stack">
      {profileError&&<div className="banner warn" role="alert">{profileError}</div>}
      <div className="card">
        <dl className="kv">
          <dt>Телефон</dt><dd>{fmtPhone(u.phone)}</dd>
          {u.company_name && <><dt>Компания</dt><dd>{u.company_name}{u.company_inn ? `, ИНН ${u.company_inn}` : ''}</dd></>}
          {c.owner && <><dt>Водитель у</dt><dd><a href={`#/admin/user/${c.owner.id}`}>{c.owner.company_name ?? c.owner.name ?? fmtPhone(c.owner.phone)}</a></dd></>}
          <dt>Был в сети</dt><dd>{u.last_seen_at ? fmtTime(u.last_seen_at) : '—'}</dd>
          <dt>Устройств</dt><dd>{c.sessions.length}</dd>
        </dl>
      </div>

      <div className="card">
        <b>Цена для этого клиента</b>
        <span className="note">Общий сбор площадки — {c.pricing.defaultFeePct}%. Персональный действует на новые заявки. Скидки и бонусы оплачивает площадка — исполнитель получает полностью.</span>
        <span className="note">Текущий сбор: {validFeeValue(c.pricing.feePctOverride)?feeLabel(c.pricing.feePctOverride):'Не подтверждён'}</span>
        {feeControls.error&&<p role="alert">{feeControls.error}</p>}
        {op&&<div className="banner warn stack" role="status">
          <b>{op.ack?'Сервер подтвердил отправленное изменение.':'Результат изменения не подтверждён.'}</b>
          <span>Запрошено: {feeLabel(op.requested)}</span>
          {op.phase==='writing'||op.phase==='checking'?<span>Сверяем карточку пользователя…</span>:<>
            {op.phase==='read'&&op.observed!==undefined&&<span>По свежему чтению: {feeLabel(op.observed)}. {op.observed===op.requested?'Значение совпадает.':'Значение отличается.'} При потерянном ответе совпадение не доказывает авторство записи.</span>}
            <button type="button" className="btn ghost small" onClick={()=>void feeControls.read()}>Перечитать текущий сбор</button>
            {verified&&<button type="button" className="btn ghost small" onClick={feeControls.release}>Разрешить новое изменение сбора</button>}
            <span className="note">Проверьте также вкладку «Журнал». Автоматического повтора записи нет.</span>
          </>}
        </div>}
        <div className="compose">
          <input className="field" inputMode="decimal" aria-label="Персональный сбор, %" placeholder="Сбор от 0 до 30%"
            value={fee} disabled={feeBlocked||resetFee} aria-invalid={!validFee} onChange={e=>setFee(e.target.value)} />
        </div>
        <label className="row"><input type="checkbox" checked={resetFee} disabled={feeBlocked} onChange={e=>setResetFee(e.target.checked)}/> Вернуть общий сбор ({c.pricing.defaultFeePct}%)</label>
        <input className="field" placeholder="Причина: свой клиент, компания с парком…" value={feeReason} maxLength={300} disabled={feeBlocked} onChange={(e) => setFeeReason(e.target.value)} />
        {!validFee&&<span className="note" role="alert">Введите сбор от 0 до 30%, не более двух знаков после запятой, или явно выберите общий сбор.</span>}
        <button className="btn small" disabled={feeBlocked||!validFee||!validFeeReason} onClick={()=>void feeControls.save(parsedFee,feeReason)}>Сохранить сбор</button>

        <div className="hr" />
        <div className="between"><b>Бонусы</b><span className="pill good">{rub(c.pricing.bonus)}</span></div>
        <span className="note">Спишутся сами при подтверждении суммы следующей заявки. Минус — списать.</span>
        <div className="compose">
          <RubInput value={bonus == null ? null : Math.abs(bonus)} onChange={(v) => setBonus(v)} placeholder="Сумма, ₽" disabled={busy||bonusBusy} />
        </div>
        <input className="field" placeholder="За что: первый заказ, извинения за ожидание…" value={bonusReason} maxLength={300} disabled={busy||bonusBusy} onChange={(e) => setBonusReason(e.target.value)} />
        <div className="grid2">
          <button className="btn ghost small" disabled={!bonusEnabled} onClick={()=>void submitBonus(-Math.abs(bonus!))}>{pendingBonus?'Повторить списание':'Списать'}</button>
          <button className="btn small" disabled={!bonusEnabled} onClick={()=>void submitBonus(Math.abs(bonus!))}>{pendingBonus?'Повторить начисление':'Начислить'}</button>
        </div>
        {bonusNotice&&<p role="status">{bonusNotice}</p>}
        {bonusError&&<p role="alert">{bonusError}</p>}
        {pendingBonus&&<div className="stack note">
          <span>Незавершённая операция: {pendingBonus.requestId}. Не отправляйте новое начисление до сверки.</span>
          <button type="button" className="btn ghost small" disabled={busy||bonusBusy} onClick={()=>void checkBonus()}>Проверить квитанцию</button>
        </div>}
        {c.pricing.bonusEntries.length > 0 && (
          <div className="stack" style={{ gap: 4 }}>
            {c.pricing.bonusEntries.slice(0, 10).map((e: any) => (
              <div key={e.id} className="sum"><span>{fmtTime(e.created_at)} · {e.note}</span><span>{e.amount > 0 ? '+' : '−'}{rub(Math.abs(e.amount))}</span></div>
            ))}
          </div>
        )}
      </div>

      <div className="card">
        <b>Роли</b>
        <span className="note">Оператор техосмотра видит только назначенные техосмотры и свои финансовые операции по ним. Страховой партнёр может работать с обоими направлениями.</span>
        <div className="row">{Object.entries(ROLE_NAMES).map(([r, n]) => (
          <button key={r} className="chip" aria-pressed={roles.includes(r)} onClick={() => setRoles(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r])}>{n}</button>
        ))}</div>
        <button className="btn small" disabled={busy || !roles.length || roles.join() === u.roles.join()} onClick={() => {
          if (roles.includes('inspection_operator') && roles.some(r => ['client','driver','master','tow','service'].includes(r))) {
            window.alert('Роль оператора техосмотра нельзя совмещать с клиентскими и ремонтными ролями.'); return;
          }
          if (!window.confirm('Сохранить новые роли пользователя?')) return;
          act(() => post(`/api/admin/users/${u.id}/roles`, { roles }), 'Роли сохранены');
        }}>Сохранить роли</button>
      </div>

      <div className="card">
        <b>{u.status === 'blocked' ? 'Пользователь заблокирован' : 'Блокировка'}</b>
        <span className="note">Блокировка сразу выкидывает со всех устройств; заявки в работе остаются — разберите их во вкладке «Заявки».</span>
        {u.status !== 'blocked' && <input className="field" placeholder="Причина" value={blockReason} onChange={(e) => setBlockReason(e.target.value)} />}
        <button className={`btn ${u.status === 'blocked' ? '' : 'bad'}`} disabled={busy || (u.status !== 'blocked' && blockReason.length < 3)} onClick={() =>
          act(()=>post(`/api/admin/users/${u.id}/block`,
            {blocked:u.status!=='blocked',reason:blockReason.trim()||undefined}),
            u.status==='blocked'?'Разблокирован':'Заблокирован',
            u.status==='blocked'?'Подтвердить снятие блокировки пользователя?':
              'Подтвердить блокировку и немедленное завершение сеансов пользователя?')}>
          {u.status === 'blocked' ? 'Разблокировать' : 'Заблокировать'}
        </button>
      </div>
    </div>
  );
}

function OrderList({ list, empty }: { list: any[]; empty: string }) {
  if (!list.length) return <div className="empty">{empty}</div>;
  return (
    <div className="rows">
      {list.map((o) => (
        <a key={o.id} href={`#/order/${o.id}`} className="list-item">
          <div className="stack" style={{ gap: 2 }}>
            <b>№{o.number} · {SERVICES[o.service]?.name}{o.is_sos ? ' · SOS' : ''}</b>
            <span className="note">{fmtTime(o.created_at)} · {o.payment_method === 'cash' ? 'наличные' : o.payment_method === 'online' ? 'онлайн' : 'счёт'}
              {o.call_out_amount != null ? ` · ${rub((o.call_out_amount ?? 0) + (o.work_amount ?? 0))}` : ''}</span>
          </div>
          <span className={`pill ${STATUS[o.status]?.tone}`}>{STATUS[o.status]?.name}</span>
        </a>
      ))}
    </div>
  );
}

type UserOrderPage={items:any[];total:number;offset:number;pageSize:number;nextOffset:number|null};

function UserOrderPages({id,role}:{id:string;role:'client'|'performer'}){
  const {me}=useMe();
  const [offset,setOffset]=useState(0);
  const scope=(me?.id??'signed-out')+':user-orders:'+id+':'+role;
  const page=useAdminScopedResource<UserOrderPage>(
    `/api/admin/users/${encodeURIComponent(id)}/orders?role=${role}&offset=${offset}`,scope,!!me?.roles.includes('admin'));
  const d=page.data;
  const valid=d&&Array.isArray(d.items)&&Number.isSafeInteger(d.total)&&d.total>=0&&d.offset===offset&&
    Number.isSafeInteger(d.pageSize)&&d.pageSize>0&&d.items.length<=d.pageSize&&
    (d.nextOffset===null||d.nextOffset===offset+d.items.length&&d.nextOffset>offset);
  const summary=useRef<HTMLParagraphElement>(null),retry=useRef<HTMLButtonElement>(null);
  const pendingFocus=useRef<HTMLElement|null>(null);
  const headingId='admin-user-orders-'+role;
  const title=role==='client'?'Как клиент':'Как исполнитель';
  useLayoutEffect(()=>{
    if(page.loading||!pendingFocus.current)return;
    const origin=pendingFocus.current;pendingFocus.current=null;
    if(document.activeElement!==document.body&&document.activeElement!==origin)return;
    (valid?summary.current:retry.current)?.focus();
  },[page.loading,d,valid]);
  function navigate(event:MouseEvent<HTMLButtonElement>,next:number){
    if(document.activeElement===event.currentTarget)pendingFocus.current=event.currentTarget;
    setOffset(next);
  }
  return <section className="card stack" aria-labelledby={headingId} aria-busy={page.loading}>
    <h3 id={headingId}>{title}</h3>
    {page.loading?<p role="status">Загружаем заявки…</p>:
      !valid?<div role="alert" className="banner warn">{page.error||'Не удалось проверить эту страницу заявок.'}
        <button ref={retry} className="btn ghost small" type="button" onClick={event=>{
          if(document.activeElement===event.currentTarget)pendingFocus.current=event.currentTarget;
          page.reload();
        }}>Повторить загрузку заявок</button>
      </div>:<>
        <p ref={summary} tabIndex={-1} role="status" className="note">
          {d.items.length?`Показано ${offset+1}–${offset+d.items.length} из ${d.total}.`:
            d.total>0?'Эта страница больше не содержит заявок.':role==='client'?'Заявок нет.':'Выездов нет.'}
          {d.items.length>0?' Сначала активные, затем завершённые и отменённые.':''}
        </p>
        {(offset>0||d.nextOffset!==null)&&
          <div className="row" role="group" aria-label={'Страницы заявок · '+title}>
            <button type="button" className="btn ghost small" disabled={offset===0}
              onClick={event=>navigate(event,Math.max(0,offset-d.pageSize))}>Предыдущая страница</button>
            <button type="button" className="btn ghost small" disabled={d.nextOffset===null}
              onClick={event=>{if(d.nextOffset!==null)navigate(event,d.nextOffset);}}>Следующая страница</button>
          </div>}
        {d.items.length>0&&<OrderList list={d.items} empty="На странице заявок нет"/>}
      </>}
  </section>;
}

function OrdersTab({ c }: { c: any }) {
  return <div className="stack">
    <UserOrderPages id={c.user.id} role="client" />
    {c.performer&&<UserOrderPages id={c.user.id} role="performer" />}
  </div>;
}

function CarsTab({ c }: { c: any }) {
  return (
    <div className="stack">
      {!c.vehicles.length && <div className="empty">Машин нет</div>}
      {c.vehicles.map((v: any) => (
        <div key={v.id} className="card">
          <div className="between"><b>{v.brand} {v.model ?? ''}{v.year ? `, ${v.year}` : ''}</b><span className="pill">{v.plate ?? 'без номера'}</span></div>
          {v.driver_phone && <span className="note">Водитель: {v.driver_name ?? ''} {fmtPhone(v.driver_phone)}</span>}
        </div>
      ))}
      {c.drivers.length > 0 && <>
        <span className="label">Водители</span>
        <div className="rows">{c.drivers.map((d: any) => (
          <a key={d.id} href={`#/admin/user/${d.id}`} className="list-item"><span>{d.name ?? 'Водитель'} · {fmtPhone(d.phone)}</span>{d.status === 'blocked' && <span className="pill bad">Заблокирован</span>}</a>
        ))}</div>
      </>}
    </div>
  );
}

function PerformerTab({ c, reload }: { c: any; reload: () => void }) {
  const { busy, run } = useAction();
  const p = c.performer;
  const b = c.balance;
  const [amount, setAmount] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const [offReason, setOffReason] = useState('');
  const act = (fn: () => Promise<unknown>, text: string) => run(fn, text).then((r) => r && reload());
  return (
    <div className="stack">
      <div className="card">
        <dl className="kv">
          <dt>Кто</dt><dd>{p.kind === 'tow' ? 'Эвакуатор' : 'Мастер'} · {p.specialties.map((s: string) => SERVICES[s]?.name ?? s).join(', ')}</dd>
          <dt>Проверка</dt><dd>{p.verification === 'approved' ? '✓ пройдена' : p.verification === 'rejected' ? 'отказ' : 'на проверке'}{p.verification_note ? ` · ${p.verification_note}` : ''}</dd>
          <dt>Статус</dt><dd>{p.tax_status === 'self_employed' ? 'Самозанятый' : p.tax_status === 'ip' ? 'ИП' : 'не указан'}{p.inn ? `, ИНН ${p.inn}` : ''}</dd>
          <dt>Машина</dt><dd>{p.car ? `${p.car.brand}, ${p.car.plate}` : '—'}</dd>
          <dt>На линии</dt><dd>{LINE[p.line_status]}{p.is_priority ? ' · первый в очереди' : ''}</dd>
        </dl>
        <div className="row">
          <button className="btn ghost small" disabled={busy} onClick={() =>
            act(() => post(`/api/admin/performers/${c.user.id}/priority`, { isPriority: !p.is_priority }), p.is_priority ? 'Убран из первых' : 'Теперь первый в очереди')}>
            {p.is_priority ? 'Убрать из «первых»' : 'Сделать первым в очереди'}</button>
          <button className="btn ghost small" onClick={() => go('admin')}>Проверка фото →</button>
        </div>
      </div>

      <div className="card">
        <b>Баланс</b>
        <div className="sum"><span>К выплате</span><span>{rub(b.to_pay)}</span></div>
        <div className="sum"><span>Выплачено</span><span>{rub(b.paid)}</span></div>
        <div className="sum"><span>Долг по наличным</span><span>{rub(b.cash_debt)}{b.paused ? ' · заявки на паузе' : ''}</span></div>
        <div className="hr" />
        <b>Начислить или списать</b>
        <RubInput value={amount == null ? null : Math.abs(amount)} onChange={setAmount} placeholder="Сумма, ₽" />
        <input className="field" placeholder="Причина: компенсация, штраф, исправление ошибки" value={reason} onChange={(e) => setReason(e.target.value)} />
        <div className="grid2">
          <button className="btn ghost small" disabled={busy || !amount || reason.length < 3} onClick={() =>
            act(() => post(`/api/admin/performers/${c.user.id}/adjust`, { amount: -Math.abs(amount!), reason }), 'Списано')}>Списать</button>
          <button className="btn small" disabled={busy || !amount || reason.length < 3} onClick={() =>
            act(() => post(`/api/admin/performers/${c.user.id}/adjust`, { amount: Math.abs(amount!), reason }), 'Начислено')}>Начислить</button>
        </div>
        {b.cash_debt > 0 && (
          <button className="btn ghost small" disabled={busy} onClick={() =>
            act(() => post(`/api/admin/performers/${c.user.id}/cash-debt-paid`, { amount: b.cash_debt }), 'Долг погашен')}>Отметить: долг {rub(b.cash_debt)} оплачен переводом</button>
        )}
      </div>

      <div className="card">
        <b>Снять с линии</b>
        <span className="note">Сразу пропадёт из всех звонков и торгов. Вернуться на линию он сможет сам — если нужно запретить, заблокируйте в «Профиль и цена».</span>
        <input className="field" placeholder="Причина — исполнитель её увидит" value={offReason} onChange={(e) => setOffReason(e.target.value)} />
        <button className="btn bad" disabled={busy || offReason.length < 3 || p.line_status === 'offline'} onClick={() =>
          act(() => post(`/api/admin/performers/${c.user.id}/offline`, { reason: offReason }), 'Снят с линии')}>Снять с линии</button>
      </div>

      <span className="label">Проводки</span>
      <div className="rows">{c.ledger.slice(0, 30).map((l: any) => (
        <div key={l.id} className="list-item">
          <div className="stack" style={{ gap: 2 }}><span>{LEDGER_KINDS[l.kind] ?? l.kind}{l.number ? ` · №${l.number}` : ''}</span><span className="note">{fmtTime(l.created_at)}{l.note ? ` · ${l.note}` : ''}</span></div>
          <b style={{ color: l.amount < 0 ? 'var(--bad)' : 'var(--good-fg)' }}>{l.amount > 0 ? '+' : '−'}{rub(Math.abs(l.amount))}</b>
        </div>
      ))}{!c.ledger.length && <div className="empty">Движений нет</div>}</div>

      <span className="label">Выплаты</span>
      <div className="rows">{c.payouts.map((po: any) => (
        <div key={po.id} className="list-item"><span>№{po.number} · {fmtTime(po.created_at)}</span><span>{rub(po.amount)} · {PAYOUT_STATUS[po.status]}</span></div>
      ))}{!c.payouts.length && <div className="empty">Выплат нет</div>}</div>
    </div>
  );
}

const LEDGER_KINDS: Record<string, string> = {
  earning: 'Начислено за заявку', payout: 'Выплата', cash_commission: 'Долг: сбор и вознаграждение с наличных', cash_commission_paid: 'Долг погашен',
  adjustment: 'Корректировка', refund_charge: 'Удержание за возврат клиенту',
};
const PAYOUT_STATUS: Record<string, string> = { pending: 'ждёт', processing: 'отправляется', paid: 'выплачено', failed: 'ошибка' };

function ReviewsTab({ c, reload }: { c: any; reload: () => void }) {
  const { busy, run } = useAction();
  return (
    <div className="stack">
      <span className="label">О нём · {c.reviewsAbout.length}</span>
      {!c.reviewsAbout.length && <div className="empty">Отзывов нет</div>}
      {c.reviewsAbout.map((r: any) => (
        <div key={r.id} className="card">
          <div className="between"><b>{'★'.repeat(r.stars)}{'☆'.repeat(5 - r.stars)} · {r.author_name ?? 'Аноним'}</b><span className="note">вес {r.weight}</span></div>
          {r.tags.length > 0 && <span className="note">{r.tags.join(' · ')}</span>}
          {r.text && <span>{r.text}</span>}
          <div className="row">
            <button className="btn ghost small" disabled={busy} onClick={() => run(() => post(`/api/admin/reviews/${r.id}`, { disputed: !r.disputed }), r.disputed ? 'Отзыв снова учитывается' : 'Отзыв оспорен — не влияет на рейтинг').then((x) => x && reload())}>
              {r.disputed ? 'Снять «оспорен»' : 'Оспорить'}</button>
            <button className="btn ghost small" disabled={busy} onClick={() => run(() => post(`/api/admin/reviews/${r.id}`, { hidden: !r.hidden }), r.hidden ? 'Отзыв показан' : 'Отзыв скрыт').then((x) => x && reload())}>
              {r.hidden ? 'Показать' : 'Скрыть'}</button>
            <a className="btn ghost small" href={`#/order/${r.order_id}`}>Заявка</a>
          </div>
        </div>
      ))}
      <span className="label">Оставил сам · {c.reviewsBy.length}</span>
      {c.reviewsBy.map((r: any) => <div key={r.id} className="sum"><span>{'★'.repeat(r.stars)} → {r.target_name ?? '—'}{r.text ? ` · ${r.text}` : ''}</span><span className="note">{fmtTime(r.created_at)}</span></div>)}
    </div>
  );
}

export function RefundForm({pay,onDone}:{pay:any;onDone:()=>void}) {
  const {busy,run}=useAction();
  const [open,setOpen]=useState(false);
  const left=Number(pay.total)-Number(pay.refunded_amount);
  const [amount,setAmount]=useState<number|null>(left);
  const [from,setFrom]=useState<'platform'|'performer'>('platform');
  const [reason,setReason]=useState('');
  const [error,setError]=useState('');
  useEffect(()=>{
    setOpen(false);setAmount(left);setFrom('platform');setReason('');setError('');
  },[pay.id,left]);
  const validAmount=amount!==null&&Number.isSafeInteger(amount)&&amount>0&&
    Number.isSafeInteger(left)&&left>0&&amount<=left;
  async function submit() {
    if(busy||!validAmount||reason.trim().length<3||reason.trim().length>300)return;
    if(!window.confirm('Подтвердить возврат '+rub(amount!)+' за счёт '+
      (from==='platform'?'площадки':'исполнителя')+'? Денежная операция может быть необратимой.'))return;
    setError('');
    const result=await run(()=>post(`/api/admin/payments/${pay.id}/refund`,
      {amount,from,reason:reason.trim()}),'Заявка на возврат отправлена');
    if(result){setOpen(false);onDone();}
    else setError('Подтверждение возврата не получено. НЕ отправляйте запрос повторно до сверки реестра возвратов и статуса у банка.');
  }
  if(!['captured','partially_refunded'].includes(pay.status)||!Number.isSafeInteger(left)||left<=0)return null;
  if(!open)return <button type="button" className="btn ghost small" onClick={()=>setOpen(true)}>Вернуть деньги</button>;
  return <div className="stack">
    <span className="note">Доступно к возврату: {rub(left)}. Перед повтором после сетевого сбоя проверьте платёжный журнал.</span>
    <RubInput value={amount} onChange={setAmount} placeholder={`До ${rub(left)}`} />
    <div className="grid2">
      <button type="button" className="seg" aria-pressed={from==='platform'} onClick={()=>setFrom('platform')}>За счёт площадки</button>
      <button type="button" className="seg" aria-pressed={from==='performer'} onClick={()=>setFrom('performer')}>Удержать у исполнителя</button>
    </div>
    <input className="field" aria-label="Причина возврата" maxLength={300}
      placeholder="Причина — клиент её увидит" value={reason} onChange={e=>setReason(e.target.value)}/>
    {error&&<div className="banner warn" role="alert">{error}</div>}
    {amount!==null&&!validAmount&&<span className="note" role="alert">Укажите сумму в целых копейках не больше доступного остатка.</span>}
    <div className="row">
      <button type="button" className="btn ghost small" disabled={busy} onClick={()=>setOpen(false)}>Отмена</button>
      <button type="button" className="btn"
        disabled={busy||!validAmount||reason.trim().length<3}
        onClick={()=>void submit()}>Вернуть {validAmount?rub(amount!):''}</button>
    </div>
  </div>;
}

const PAY_STATUS: Record<string, string> = {
  created: 'создан', pending: 'ждёт оплаты', held: 'заморожен', captured: 'списан', refunded: 'возвращён', partially_refunded: 'частично возвращён', cancelled: 'отменён', failed: 'ошибка',
};
export const payStatus = (s: string) => PAY_STATUS[s] ?? s;

function PaymentsTab({ c, reload }: { c: any; reload: () => void }) {
  if (!c.payments.length) return <div className="empty">Платежей через площадку нет — заявки оплачивались наличными</div>;
  return (
    <div className="stack">
      {c.payments.map((p: any) => (
        <div key={p.id} className="card">
          <div className="between"><b>№{p.number} · {p.kind === 'call_out' ? 'выезд' : 'работа'} · {p.method === 'invoice' ? 'счёт' : p.method === 'sbp' ? 'СБП' : 'карта'}</b><span className="pill">{payStatus(p.status)}</span></div>
          <div className="sum"><span>Списано с клиента</span><span>{rub(p.total)}</span></div>
          {p.refunded_amount > 0 && <div className="sum"><span>Возвращено</span><span>{rub(p.refunded_amount)}</span></div>}
          <RefundForm pay={p} onDone={reload} />
        </div>
      ))}
    </div>
  );
}

const ACTIONS: Record<string, string> = {
  'payment.refund': 'Возврат', 'balance.adjust': 'Корректировка баланса', 'client.fee': 'Сбор клиента', 'client.bonus': 'Бонусы', 'order.discount': 'Скидка на заявку',
  'order.resolve': 'Разбор заявки', 'performer.offline': 'Снят с линии', 'performer.verify': 'Решение по проверке', 'performer.priority': 'Первый в очереди',
  'user.roles': 'Роли', 'user.block': 'Блокировка', 'user.unblock': 'Разблокировка', 'document.view': 'Просмотр документа', 'document.review': 'Проверка фото',
};
function LogTab({ c }: { c: any }) {
  if (!c.audit.length) return <div className="empty">Действий не было</div>;
  return (
    <div className="rows">{c.audit.map((a: any) => (
      <div key={a.id} className="list-item">
        <div className="stack" style={{ gap: 2 }}>
          <span>{ACTIONS[a.action] ?? a.action}{a.data?.reason ? ` · ${a.data.reason}` : ''}{a.data?.amount ? ` · ${rub(Math.abs(a.data.amount))}` : ''}</span>
          <span className="note">{fmtTime(a.created_at)} · {a.actor_phone ? fmtPhone(a.actor_phone) : 'система'}</span>
        </div>
      </div>
    ))}</div>
  );
}
