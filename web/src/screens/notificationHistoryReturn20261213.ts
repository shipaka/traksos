type ReturnContext={
  scope:string;cursors:(number|null)[];noticeId:number;readFailed:boolean;
};
const marker='traksosNoticeReturn';
const memory=new Map<string,ReturnContext>();
const historyState=()=>history.state&&typeof history.state==='object'?{...history.state}:{};
if(typeof window!=='undefined')window.addEventListener('traksos-auth-session-change',()=>memory.clear());

export function noticeReturnScope(account:string,epoch:number){
  return JSON.stringify([account,epoch]);
}
export function readNoticeReturn(scope:string){
  const key=history.state?.[marker];
  const saved=typeof key==='string'?memory.get(key):undefined;
  return saved?.scope===scope&&location.hash==='#/notifications'?{key,...saved}:null;
}
export function saveNoticeReturn(scope:string,cursors:(number|null)[],noticeId:number){
  if(location.hash!=='#/notifications')return undefined;
  const state=historyState(),prior=state[marker];
  const key=Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
  if(typeof prior==='string')memory.delete(prior);
  memory.set(key,{scope,cursors:[...cursors],noticeId,readFailed:false});
  if(memory.size>40){
    const first=memory.keys().next().value;
    if(first!==undefined)memory.delete(first);
  }
  try{history.replaceState({...state,[marker]:key},'');return key;}
  catch{memory.delete(key);return undefined;}
}
export const noticeReadFailureEvent='traksos:notification-mark-failed';
export function flagNoticeReadFailure(key:string|undefined){
  const saved=key?memory.get(key):undefined;
  if(!saved)return;
  saved.readFailed=true;
  window.dispatchEvent(new CustomEvent(noticeReadFailureEvent,{detail:key}));
}

const targetMarker='traksosNoticeTarget';
export function markNoticeTarget(key:string|undefined,hash:string){
  if(!key||!memory.has(key)||location.hash!==hash)return;
  try{history.replaceState({...historyState(),[targetMarker]:key},'');}catch{/* direct route still works */}
}
export function cameFromNotice(scope:string){
  const key=history.state?.[targetMarker];
  return typeof key==='string'&&memory.get(key)?.scope===scope;
}
