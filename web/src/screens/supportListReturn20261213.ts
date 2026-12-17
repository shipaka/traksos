type Context={scope:string;hash:string;status:'open'|'closed';page:number;draft:string;number:string;overdue:boolean;assignment?:'all'|'mine'|'unassigned';assigneeName?:string;assigneeDraft?:string;href:string};
const marker='traksosSupportListReturn';
const memory=new Map<string,Context>();
if(typeof window!=='undefined')window.addEventListener('traksos-auth-session-change',()=>memory.clear());

export function restoredSupportList(scope:string){
  const key=history.state?.[marker];
  const saved=typeof key==='string'?memory.get(key):undefined;
  return saved?.scope===scope&&saved.hash===location.hash?saved:null;
}
export function rememberSupportList(scope:string,entry:Omit<Context,'scope'|'hash'>){
  const state=history.state&&typeof history.state==='object'?{...history.state}:{};
  const prev=state[marker];
  if(typeof prev==='string')memory.delete(prev);
  const key=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  memory.set(key,{...entry,scope,hash:location.hash});
  if(memory.size>40){
    const first=memory.keys().next().value;
    if(first!==undefined)memory.delete(first);
  }
  // An opaque history marker only. No topic, ticket id or search in URL/storage.
  try{history.replaceState({...state,[marker]:key},'');}catch{memory.delete(key);}
}
