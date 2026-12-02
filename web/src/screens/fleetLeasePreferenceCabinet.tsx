import {useLayoutEffect,useReducer,useRef} from 'react';
import {getToken} from '../api.ts';
import {createFleetLeasePreferenceBrowser} from './fleetLeasePreferenceBrowser.ts';
import {FleetLeasePreferenceHost} from './fleetLeasePreferenceHost.tsx';
import {FleetLeasePreferenceRoot,type LeaseCabinetIdentity} from './fleetLeasePreferenceRoot.ts';

/** Construct once in the existing authenticated owner workspace root, never
 * inside this slot's render or a per-route component. Parent independently
 * supplies canonical actor, current bearer and non-reused authority epoch.
 * On logout/role/org/policy changes call root.invalidate; dispose at root exit. */
export function createFleetLeasePreferenceCabinetRoot(resolveIdentity:()=>LeaseCabinetIdentity|null){
  return new FleetLeasePreferenceRoot({
    identity(){
      const p=resolveIdentity(),token=getToken();
      return p&&token&&p.token===token?p:null;
    },
    available:()=>document.visibilityState==='visible'&&navigator.onLine,
    now:()=>Math.floor(performance.now()),
    connect:(resolve,boundary)=>createFleetLeasePreferenceBrowser(resolve,boundary)
  });
}

/** Default-off unmounted slot for the existing fleet settings/calendar.
 * No mount-time request, no new navigation, no change to the approved panel. */
export function FleetLeasePreferenceCabinet({enabled,root}:{enabled?:boolean;root:FleetLeasePreferenceRoot|null}){
  return enabled===true&&root?<BoundCabinet root={root}/>:null;
}
function BoundCabinet({root}:{root:FleetLeasePreferenceRoot}){
  const [,render]=useReducer((n:number)=>n+1,0);
  const mounted=useRef<FleetLeasePreferenceRoot|null>(null);
  useLayoutEffect(()=>{
    mounted.current=root;
    const unsubscribe=root.subscribe(()=>render());
    render();
    return ()=>{mounted.current=null;unsubscribe();};
  },[root]);
  const binding=root.bind();
  if(binding.status==='hidden')return null;
  if(binding.status==='active')return <FleetLeasePreferenceHost enabled client={root.client}/>;
  return <section className="card stack" aria-label="Напоминания об аренде и лизинге">
    <h3>Напоминания об аренде и лизинге</h3>
    <p className="note" role="status">{binding.status==='discovering'?'Проверяем доступ к настройкам…':
      binding.status==='settling'?'Завершается предыдущий запрос. Не отправляйте настройки повторно.':
      'Для работы с напоминаниями проверьте доступ к настройкам.'}</p>
    {binding.status==='unavailable'&&<button type="button" className="btn ghost small"
      onClick={()=>{if(mounted.current===root)void binding.discover();}}>Проверить доступ</button>}
  </section>;
}
