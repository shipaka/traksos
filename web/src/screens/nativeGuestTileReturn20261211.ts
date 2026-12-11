// In-memory, one-shot public navigation checkpoint. Never store an auth draft.
let pending:{id:string;origin:string;destination:string;entered:boolean}|null=null;
const isHome=(hash:string)=>hash===''||hash==='#'||hash==='#/';
function clear(){
  pending=null;
  window.removeEventListener('hashchange',observe);
  window.removeEventListener('traksos-auth-session-change',clear);
  window.removeEventListener('traksos-auth-external-change',clear);
}
function observe(event:HashChangeEvent){
  const saved=pending;
  if(!saved)return;
  const from=new URL(event.oldURL).hash,to=new URL(event.newURL).hash;
  if(!saved.entered&&from===saved.origin&&to===saved.destination){saved.entered=true;return;}
  if(saved.entered&&from===saved.destination&&isHome(to))return;
  clear();
}
export function rememberNativeGuestTile(id:string,destination:string){
  clear();
  if(!isHome(location.hash))return;
  pending={id,origin:location.hash,destination,entered:false};
  window.addEventListener('hashchange',observe);
  window.addEventListener('traksos-auth-session-change',clear);
  window.addEventListener('traksos-auth-external-change',clear);
}
export function takeNativeGuestTile():string|null{
  const id=pending?.entered&&isHome(location.hash)?pending.id:null;
  clear();
  return id;
}
