import {useLayoutEffect,useReducer,useRef} from 'react';
import {FleetLeaseReminderPreferencePanel} from './fleetLeaseReminderPreferencePanel.tsx';
import type {FleetLeasePreferenceClient} from './fleetLeasePreferenceClient.ts';

type Props={enabled?:boolean;client:FleetLeasePreferenceClient|null};
/** Optional slot for the existing fleet settings/calendar parent.
 * Parent retains the root client and supplies an independent live grant.
 * Mount/unmount never performs network I/O or disposes the root client. */
export function FleetLeasePreferenceHost({enabled,client}:Props){
  return enabled===true&&client?<BoundPanel client={client}/>:null;
}
function BoundPanel({client}:{client:FleetLeasePreferenceClient}){
  const [,render]=useReducer((n:number)=>n+1,0);
  const mounted=useRef<FleetLeasePreferenceClient|null>(null);
  useLayoutEffect(()=>{
    mounted.current=client;
    const unsubscribe=client.subscribe(()=>render());
    // Catch changes between render and subscription; no transport.
    render();
    return ()=>{mounted.current=null;unsubscribe();};
  },[client]);
  const binding=client.bindPanel();
  if(binding.view.status==='hidden')return null;
  return <FleetLeaseReminderPreferencePanel key={binding.scopeVersion}
    view={binding.view}
    onReload={()=>{if(mounted.current===client)void binding.reload();}}
    onEdit={draft=>{if(mounted.current===client)binding.edit(draft);}}
    onConfirmSave={()=>{if(mounted.current===client)void binding.save();}}
  />;
}
