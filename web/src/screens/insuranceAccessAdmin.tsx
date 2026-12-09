import {useEffect,useRef,useState} from 'react';
import {get,put} from '../api.ts';
import {useAction,useMe} from '../ui.tsx';
import {useAdminScopedResource} from '../adminScopedResource20261124.ts';

import {validInsuranceAccess,type InsuranceAccessSnapshot as InsuranceAccess} from './adminAccountPresentation20261209.ts';

/** Admin-only switch; private partner phone is never sent to the web UI. */
export function InsuranceAccessAdmin() {
  const {me}=useMe();
  const admin=!!me?.roles.includes('admin');
  const scope=(me?.id??'signed-out')+':insurance-access';
  const latestScope=useRef(scope);
  latestScope.current=scope;
  const state=useAdminScopedResource<InsuranceAccess>('/api/admin/insurance-access',scope,admin);
  const {busy,run}=useAction();
  const [toggleError,setToggleError]=useState(''),[checking,setChecking]=useState(false),[needsRead,setNeedsRead]=useState(false),[notice,setNotice]=useState('');
  const [checked,setChecked]=useState<{scope:string;value:InsuranceAccess}|null>(null);
  const lock=useRef(false),request=useRef(0);
  useEffect(()=>{request.current++;lock.current=false;setToggleError('');setChecking(false);setNeedsRead(false);setNotice('');setChecked(null);return ()=>{request.current++;};},[scope,admin]);
  async function verify(expected?:boolean){
    if(!admin||lock.current)return;
    const n=++request.current,startedAs=scope;lock.current=true;setChecking(true);setNotice('');
    try{const x=await get<unknown>('/api/admin/insurance-access');if(request.current!==n||latestScope.current!==startedAs)return;
      if(!validInsuranceAccess(x))throw Error();
      setChecked({scope:startedAs,value:x});
      if(expected!==undefined&&x.registrationOpen!==expected){setToggleError('Ответ записи и актуальная настройка различаются. Сверьте допуск перед новым изменением.');setNeedsRead(true);}
      else{setNeedsRead(false);setToggleError('');setNotice(expected===undefined?'Действующий допуск сверён.':'Изменение подтверждено повторным чтением.');}
    }catch{if(request.current===n&&latestScope.current===startedAs){setNeedsRead(true);setToggleError('Не удалось сверить допуск. Повторите только чтение.');}}
    finally{if(request.current===n&&latestScope.current===startedAs){lock.current=false;setChecking(false);}}
  }

  const value=checked?.scope===scope?checked.value:state.data;
  const valid=validInsuranceAccess(value);
  if(!admin)return <section className="card stack">
    <b>Страховые партнёры</b><p role="alert">Управление допуском страховых агентов доступно только администратору.</p>
  </section>;
  if(!valid)return <section className="card stack" aria-label="Допуск страховых агентов">
    <b>Страховые партнёры</b>
    <div className="note" role={state.error||value?'alert':'status'}>
      {state.error?'Не удалось загрузить настройки: '+state.error:
        value?'Сервер вернул неполные настройки допуска. Не меняем регистрацию до проверки.':
        'Загружаем действующие настройки допуска…'}
    </div>
    {(state.error||value)&&<button type="button" className="btn ghost small"
      onClick={state.reload}>Повторить загрузку настроек</button>}
  </section>;
  const next=!value.registrationOpen;
  return <section className="card stack" aria-label="Допуск страховых агентов">
    <b>Страховые партнёры</b>
    <span className="note">Первый агент закрепляется за одним номером в закрытых настройках сервера.
      Этот номер не может использоваться для регистрации клиента, мастера или другого кабинета.</span>
    <span className="note">Основной агент: {value.primaryConfigured?'номер закреплён':'номер ещё не задан'}.
      Активных страховых партнёров: {value.registeredCount}.</span>
    {toggleError&&<div className="banner warn" role="alert">{toggleError}</div>}{notice&&<p role="status">{notice}</p>}{checking&&<p role="status">Проверяем действующий допуск…</p>}
    <button type="button" className="opt" aria-pressed={value.registrationOpen}
      disabled={busy||checking||needsRead||state.loading||(next&&!value.primaryConfigured)}
      onClick={async()=>{
        if(lock.current||needsRead)return;
        const startedAs=scope;const n=++request.current;lock.current=true;setChecking(true);setNeedsRead(true);setToggleError('');setNotice('');
        const result=await run(()=>put('/api/admin/settings/insurancePartners',{registrationOpen:next}),null);
        if(request.current!==n||latestScope.current!==startedAs)return;
        lock.current=false;setChecking(false);
        if(result)await verify(next);
        else setToggleError('Изменение допуска не подтверждено. Сначала нажмите «Сверить текущий допуск».');
      }}>
      <b>{value.registrationOpen?'Настройка: регистрация разрешена':'Настройка: регистрация закрыта'}</b>
      <small>Нажмите, чтобы {next?'разрешить новые регистрации':'запретить новые регистрации'}.
        Существующие страховые кабинеты продолжат работать.</small>
    </button>
    <button type="button" className="btn ghost small" disabled={busy||checking||state.loading} onClick={()=>void verify()}>
      Сверить текущий допуск
    </button>
    {!value.primaryConfigured&&<span className="note">{value.registrationOpen?'Настройка разрешает регистрацию, но закреплённый номер отсутствует: фактически регистрация недоступна. ':'Регистрация недоступна. '}Сначала укажите номер первого агента через защищённую команду на VPS.</span>}
  </section>;
}
