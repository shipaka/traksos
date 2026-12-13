const memory = new Map<string,{scope:string;hash:string;query:string;offset:number;href:string}>();
const marker = 'traksosAdminGlobalSearch';
export const clearAdminGlobalSearchMemory = () => memory.clear();
if(typeof window!=='undefined')window.addEventListener('traksos-auth-session-change',clearAdminGlobalSearchMemory);

export function readAdminGlobalSearch(scope:string){
  const key=history.state?.[marker];
  const saved=typeof key==='string'?memory.get(key):undefined;
  return saved?.scope===scope&&saved.hash===location.hash?saved:null;
}
export function keepAdminGlobalSearch(scope:string,query:string,offset:number,href:string){
  const state=history.state&&typeof history.state==='object'?{...history.state}:{};
  const old=state[marker];
  if(typeof old==='string')memory.delete(old);
  const key=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  memory.set(key,{scope,hash:location.hash,query,offset,href});
  while(memory.size>40){
    const first=memory.keys().next().value;
    if(first===undefined)break;
    memory.delete(first);
  }
  // No query, result or account identifier enters URL or storage.
  try{history.replaceState({...state,[marker]:key},'');}catch{memory.delete(key);}
}
