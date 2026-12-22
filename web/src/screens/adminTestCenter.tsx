import { useEffect, useState } from 'react';
import { get, post } from '../api.ts';
import { inSandboxSession, switchReviewRole } from './isolatedSandbox.tsx';
import './adminTestCenter.css';
import { NavGlyph } from '../navGlyph.tsx';
import { checkedSandboxEntryUrl } from './adminSandboxEntry20261124.ts';

// Only the role-selection UI lives here. Authorized sandbox tickets open
// actual TrakSOS role workspaces on a separate origin and isolated database.
// The retired React mini-dashboard/fictional order implementation is gone.
type DemoRole='client'|'owner'|'driver'|'master'|'tow'|'service'|
  'master_service'|'insurer'|'inspection'|'courier'|'moderator'|'admin';
type RoleInfo={id:DemoRole;icon:string;label:string;subtitle:string};
const DEMO_ROLES:RoleInfo[]=[
  {id:'client',icon:'＋',label:'Клиент',subtitle:'Помощь на дороге, гараж и магазин'},
  {id:'owner',icon:'▦',label:'Владелец / автопарк',subtitle:'Машины, водители и расходы'},
  {id:'driver',icon:'◉',label:'Сотрудник автопарка',subtitle:'Закреплённая техника'},
  {id:'master',icon:'wrench',label:'Выездной мастер',subtitle:'Смена, выезды и магазин'},
  {id:'tow',icon:'tow',label:'Эвакуаторщик',subtitle:'Эвакуация грузового транспорта'},
  {id:'service',icon:'garage',label:'Рембаза / СТО',subtitle:'Записи, заказ-наряды и магазин'},
  {id:'master_service',icon:'garage',label:'Мастер и своя СТО',subtitle:'Выезды, ремонт и магазин'},
  {id:'insurer',icon:'◇',label:'Страховой партнёр',subtitle:'Заявки, документы, полисы'},
  {id:'inspection',icon:'▣',label:'Оператор техосмотра',subtitle:'Диагностические карты и осмотры'},
  {id:'courier',icon:'truck',label:'Курьер запчастей',subtitle:'Рейсы и подтверждение доставки'},
  {id:'moderator',icon:'⚑',label:'Модератор',subtitle:'Споры и проверка партнёров'},
  {id:'admin',icon:'⚙',label:'Администратор',subtitle:'Контроль платформы'},
];
const rolePath=(id:DemoRole)=>'#/admin/test-center/'+id;
function FullFidelityRoleLauncher({role}:{role:RoleInfo}) {
  const [message,setMessage]=useState('Проверяем доступ к изолированной тестовой базе…');
  const [retry,setRetry]=useState(0);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    setFailed(false);
    setMessage('Проверяем доступ к изолированной тестовой базе…');
    void get<{enabled:boolean;reason?:string}>('/api/admin/sandbox/status')
      .then(status=>{
        if(!active)throw new Error('Переход отменён');
        if(status?.enabled!==true)
          throw new Error(status?.reason||'Полноценный тестовый сервер ещё не подключён.');
        return post<{entryUrl:string;role:string}>('/api/admin/sandbox/ticket',{role:role.id});
      })
      .then(result=>{
        if(!active)return;
        const entry=checkedSandboxEntryUrl(result?.entryUrl,role.id,result?.role,location.origin);
        location.assign(entry);
      })
      .catch(e=>{if(active){setFailed(true);setMessage(e instanceof Error?e.message:'Ошибка доступа к тестовому серверу');}});
    return ()=>{active=false;};
  },[role.id,retry]);
  return <main className="sandbox-root stack" style={{maxWidth:720,margin:'28px auto'}}>
    <span className="pill accent">НАСТОЯЩИЙ КАБИНЕТ · ТЕСТОВАЯ ВЕРСИЯ</span>
    <h1>{role.label}</h1><p role={failed?'alert':'status'}>{message}</p>
    {failed&&<button className="btn ghost" type="button" onClick={()=>setRetry(x=>x+1)}>
      Повторить подключение к тестовому серверу
    </button>}
    <p className="note">На отдельном адресе открываются настоящие экраны TrakSOS с тестовыми аккаунтами, базой и платёжным имитатором. Песочница может содержать новые изменения раньше основного сайта.</p>
    <div className="row"><a className="btn ghost" href="#/admin/test-center">← Выбор кабинета</a></div>
  </main>;
}
type Peer = {enabled:boolean;reason?:string;buildRevision?:string;sandboxRevision?:string};
const revision=(s?:string)=>s && /^[a-f0-9]{7,64}$/i.test(s)?s.slice(0,8):'не определена';

function ServerStatus({local}:{local:boolean}){
  const [attempt,retry]=useState(0);
  const [message,setMessage]=useState('');
  useEffect(()=>{
    const controller=new AbortController();
    const options={signal:controller.signal};
    async function read(){
      if(local){
        const health=await get('/api/health',options);
        if(health?.sandbox!==true || health.db!==true)throw Error();
        const version=location.hostname==='127.0.0.1' && health.buildRevision==='unknown'
          ? 'Локальный стенд' : 'Версия стенда · '+revision(health.buildRevision);
        try{
          const shop=await get('/api/shop?light=1',options);
          if(typeof shop?.enabled!=='boolean')throw Error();
          return version+(shop.enabled?' · Магазин включён':' · Магазин закрыт. Проверьте настройки стенда и магазина.');
        }catch{return version+' · Статус магазина недоступен';}
      }
      const peer=await get<Peer>('/api/admin/sandbox/status',options);
      if(peer?.enabled!==true)return peer?.reason||'Не удалось проверить подключение';
      return 'Сайт '+revision(peer.buildRevision)+' · Стенд '+revision(peer.sandboxRevision)+
        (peer.buildRevision && peer.sandboxRevision && peer.buildRevision!==peer.sandboxRevision?' · Версии различаются':'');
    }
    void read().catch(()=>'Не удалось проверить подключение').then(value=>{
      if(!controller.signal.aborted)setMessage(value);
    });
    return ()=>controller.abort();
  },[attempt,local]);
  return <div className="review-health">
    <span role="status">{message||'Проверяем подключение…'}</span>
    <button type="button" disabled={!message} onClick={()=>{setMessage('');retry(n=>n+1);}}>Обновить</button>
  </div>;
}

export function AdminTestCenter({roleId}:{roleId?:string;fullFidelity?:boolean}) {
  const local=inSandboxSession();
  const role=DEMO_ROLES.find(r=>r.id===roleId);
  const [query,filter]=useState('');
  const [busy,select]=useState('');
  const [error,setError]=useState('');
  if(role && !local)return <FullFidelityRoleLauncher role={role}/>;
  const term=query.trim().toLowerCase().replace(/ё/g,'е');
  const matches=role?[role]:DEMO_ROLES.filter(r=>{
    const alias=r.subtitle.includes('магазин')?' запчасти каталог корзина':'';
    return (r.label+' '+r.subtitle+alias).toLowerCase().replace(/ё/g,'е').includes(term);
  });
  async function change(id:DemoRole){
    if(busy)return;
    select(id);setError('');
    try{await switchReviewRole(id);}
    catch{select('');setError('Переход не удался. Повторите выбор или заново откройте тестового администратора через основной сайт.');}
  }
  return <main className="sandbox-root stack review-center" aria-label="Тестовый центр администратора">
    <header>
      <a href="#/admin">← Вернуться в админку</a>
      <h1>Тестирование кабинетов</h1>
      <p>Выберите роль для работы с учебной базой. Клиенты не получают сообщений, деньги не списываются.</p>
      <ServerStatus local={local}/>
    </header>
    {role?<a href="#/admin/test-center" className="btn ghost">← Выбор кабинета</a>:<div className="review-find">
      <input type="search" aria-label="Поиск по кабинетам" placeholder="Роль или раздел" value={query} onChange={e=>filter(e.target.value)}/>
      <span aria-live="polite">{matches.length} из {DEMO_ROLES.length}</span>
    </div>}
    {error&&<div role="alert">{error}</div>}
    {!matches.length&&<button type="button" className="btn ghost" onClick={()=>filter('')}>Показать все кабинеты</button>}
    <div className="sandbox-role-grid" role="group" aria-label="Выбор тестового кабинета">
      {matches.map(r=>{
        const body=<><span className="sandbox-role-icon" aria-hidden="true"><NavGlyph glyph={r.icon}/></span>
          <b>{r.label}</b><span>{r.subtitle}</span><strong>{busy===r.id?'Открываем…':'Открыть кабинет →'}</strong></>;
        return local
          ? <button type="button" key={r.id} className="sandbox-role-card" value={r.id} disabled={!!busy} onClick={()=>change(r.id)}>{body}</button>
          : <a key={r.id} className="sandbox-role-card" href={rolePath(r.id)}>{body}</a>;
      })}
    </div>
  </main>;
}
