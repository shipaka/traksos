import {useLayoutEffect,useState} from 'react';
import {MasterNextWorkCabinetHost} from './masterNextWorkCabinetHost.tsx';
import type {MasterNextWorkCabinetRoot} from './masterNextWorkCabinetRoot.ts';

interface Props{
  runtime:MasterNextWorkCabinetRoot;enabled:boolean;hintsEnabled:boolean;
  production:boolean;online:boolean;
  terms:{version:string;text:string}|null;consentMaxAgeMs:number;
  /** Existing incoming view, not an arbitrary navigation or accept callback. */
  openIncoming:()=>void;
}
/** Optional existing-style slot. Attach runtime in the authenticated parent,
 * not here: root must survive a route remount. Parent must reconcile on each
 * verified identity/mode change; keep it default-off until approved. */
export function MasterNextWorkRootSlot(p:Props){
  const [,update]=useState(0);
  useLayoutEffect(()=>p.runtime.subscribe(()=>update(n=>n+1)),[p.runtime]);
  useLayoutEffect(()=>{
    p.runtime.reconcile();
    if(!p.enabled||!p.production||!p.online)p.runtime.invalidate();
  },[p.runtime,p.enabled,p.production,p.online]);
  if(p.enabled!==true||p.production!==true||p.online!==true)return null;
  const v=p.runtime.view();
  if(!v.grant&&!v.busy&&!p.runtime.canActivate())return null;
  if(!v.grant)return <div className="card stack">
    <button className="btn ghost" type="button" disabled={v.busy||!p.runtime.canActivate()}
      onClick={()=>void p.runtime.activate()}>{v.busy?'Проверяем доступ…':'Открыть настройки подсказок'}</button>
  </div>;
  return <div className="stack">
    {p.hintsEnabled&&!v.selection&&p.runtime.canSelectCurrent()&&<button type="button" className="btn ghost"
      onClick={()=>p.runtime.selectCurrent()}>Выбрать открытую заявку для проверки</button>}
    <MasterNextWorkCabinetHost root={p.runtime.root} grant={v.grant}
      managementEnabled={p.enabled} hintsEnabled={p.hintsEnabled}
      production={p.production} online={p.online} terms={p.terms} consentMaxAgeMs={p.consentMaxAgeMs}
      completion={null} isCompletionCurrent={()=>false}
      freshDiscovery={{controller:p.runtime.discovery,selection:v.selection,isSelected:s=>p.runtime.isSelected(s)}}
      openIncoming={p.openIncoming}/>
  </div>;
}
