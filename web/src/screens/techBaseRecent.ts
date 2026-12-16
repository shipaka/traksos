import {useSyncExternalStore} from 'react';
import {getSessionEpoch,getToken} from '../api.ts';

type Scope='public'|'driver'|'master';
type Ref={id:string;version:string};
const empty:readonly Ref[]=[];
const entries=new Map<string,readonly Ref[]>();
const watchers=new Set<()=>void>();
const subscribe=(listener:()=>void)=>{watchers.add(listener);return ()=>{watchers.delete(listener);};};
function notify(){for(const listener of watchers)listener();}
export function techBaseRecentKey(scope:Scope){
 if(scope==='public')return 'public';
 return getToken()?scope+':'+getSessionEpoch():null;
}
export function useTechBaseRecent(scope:Scope){
 return useSyncExternalStore(subscribe,()=>{
  const key=techBaseRecentKey(scope);
  return key?(entries.get(key)??empty):empty;
 },()=>empty);
}
export function openedTechBaseReference(scope:Scope,requestKey:string|null,ref:Ref){
 // Store only exact, successfully opened references; no titles, vehicle IDs or payloads.
 if(!requestKey||requestKey!==techBaseRecentKey(scope)||
  !/^[a-z0-9][a-z0-9-]{0,95}$/.test(ref.id)||!/^r[1-9][0-9]{0,5}$/.test(ref.version))return;
 const prev=entries.get(requestKey)??empty;
 const changed=({id,version}:Ref)=>id!==ref.id||version!==ref.version;
 if(prev.length&&!changed(prev[0]))return;
 entries.set(requestKey,[{id:ref.id,version:ref.version},...prev.filter(changed)].slice(0,5));
 notify();
}
if(typeof window!=='undefined'){
 for(const event of ['traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])
  window.addEventListener(event,()=>{
   for(const key of entries.keys())if(key!=='public')entries.delete(key);
   notify();
  });
}
