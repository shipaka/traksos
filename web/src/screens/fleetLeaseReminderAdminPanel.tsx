import {useLayoutEffect,useReducer,useRef} from 'react';
import {API_URL,getToken} from '../api.ts';
import {FleetLeaseReminderAdminClient,type LeaseMonitorIdentity} from './fleetLeaseReminderAdminClient.ts';

/** Construct once at the independently authorized admin root. Parent must
 * invalidate every role/session/policy transition, including same-token ABA,
 * and dispose on workspace exit. No requests on construction or mount. */
export function createFleetLeaseReminderAdminRoot(identity:()=>LeaseMonitorIdentity|null){
  const client=new FleetLeaseReminderAdminClient({
    identity(){
      const p=identity(),token=getToken();
      return p&&token&&p.token===token?p:null;
    },
    available:()=>document.visibilityState==='visible'&&navigator.onLine,
    now:()=>performance.now(),origin:location.origin,apiBase:API_URL,fetch:(url,init)=>fetch(url,init)
  });
  const invalidate=()=>client.invalidate();
  const refresh=()=>client.refreshView();
  const events=['traksos-auth-external-change','traksos-auth-expired','offline','pagehide'] as const;
  for(const name of events)window.addEventListener(name,invalidate);
  window.addEventListener('online',refresh);
  document.addEventListener('visibilitychange',invalidate);
  const tick=setInterval(refresh,1000); // view expiry only, no network
  let disposed=false;
  return {client,invalidate,refresh,dispose(){
    if(disposed)return;disposed=true;
    clearInterval(tick);
    for(const name of events)window.removeEventListener(name,invalidate);
    window.removeEventListener('online',refresh);
    document.removeEventListener('visibilitychange',invalidate);
    client.dispose();
  }};
}
export function FleetLeaseReminderAdminPanel({enabled,client}:{enabled?:boolean;client:FleetLeaseReminderAdminClient|null}){
  return enabled===true&&client?<BoundPanel client={client}/>:null;
}
function BoundPanel({client}:{client:FleetLeaseReminderAdminClient}){
  const [,render]=useReducer((n:number)=>n+1,0);
  const mounted=useRef<FleetLeaseReminderAdminClient|null>(null);
  useLayoutEffect(()=>{
    mounted.current=client;
    const unsub=client.subscribe(()=>render());render();
    return ()=>{mounted.current=null;unsub();client.invalidate();};
  },[client]);
  const binding=client.bind(),v=binding.view;
  if(v.status==='hidden')return null;
  const rows=v.status==='ready'?[
    ['Всего задач',v.value.total],['Ожидают',v.value.pending],['Готовы к обработке',v.value.ready],
    ['В обработке',v.value.running],['Истёк срок захвата',v.value.expired],
    ['Завершены',v.value.done],['Исчерпаны попытки',v.value.exhausted]
  ] as const:[];
  return <section className="card stack" aria-label="Очередь напоминаний автопарка">
    <h3>Напоминания об аренде и лизинге</h3>
    <p className="note">Статистика задач очереди, не количество доставленных сообщений.</p>
    {v.status==='ready'?<>
      <p className="note">Рабочий день (Москва): {v.value.businessDay}</p>
      <dl>{rows.map(([label,value])=><div key={label} className="row">
        <dt>{label}</dt><dd>{value.toLocaleString('ru-RU')}</dd>
      </div>)}</dl>
      {(v.value.exhausted>0||v.value.expired>0)&&<p role="status">Есть задачи, требующие проверки. Повторный запуск из этой панели недоступен.</p>}
    </>:<p role="status">{v.status==='loading'?'Получаем статистику…':
      v.status==='unavailable'?'Статистика недоступна. Повторите запрос позже.':'Обновите статистику для текущего рабочего дня.'}</p>}
    <button className="btn ghost small" type="button" disabled={v.status==='loading'}
      onClick={()=>{if(mounted.current===client)void binding.refresh();}}>Обновить статистику</button>
  </section>;
}
