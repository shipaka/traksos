const prefix = 'traksos.first-role-tour.v1:';
export const firstRoleTourEvent = 'traksos-first-role-tour';
export const firstRoleTourTopicCounts = [3,4,3,4] as const;
export const firstRoleTourStepCount = firstRoleTourTopicCounts.length;
export type FirstRoleTourState = { step: number; completed: boolean; showMenu: boolean; visited?: number };
const memory = new Map<string,string>();

function idKey(id: unknown): string | null {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id) ? prefix + id : null;
}

export function readFirstRoleTour(id: unknown): FirstRoleTourState | null {
  const key=idKey(id);
  if (!key) return null;
  try {
    let value=memory.get(key);
    if(value===undefined)value=localStorage.getItem(key)??undefined;
    const state=JSON.parse(value??'null');
    return state && Number.isInteger(state.step) && state.step>=0 && state.step<firstRoleTourStepCount &&
      typeof state.completed==='boolean' && typeof state.showMenu==='boolean' &&
      (!state.completed || state.step===firstRoleTourStepCount-1) && (state.completed || state.showMenu) &&
      (state.visited===undefined || (Number.isInteger(state.visited) && state.visited>=0 && state.visited<=((1<<firstRoleTourTopicCounts[state.step])-1)))
      ? state : null;
  } catch { return null; }
}

function write(id: unknown, state: FirstRoleTourState) {
  const key=idKey(id);
  if(!key)return;
  const serialized=JSON.stringify(state);
  try {
    localStorage.setItem(key,serialized);
    memory.delete(key);
  } catch { memory.set(key,serialized); }
  if(typeof window!=='undefined')window.dispatchEvent(new Event(firstRoleTourEvent));
}

export function isFirstRoleTourCustomer(roles: readonly string[]) {
  return roles.length>0 && roles.every(role=>role==='client'||role==='driver');
}

export function enrollFirstRoleTour(intent: string | null | undefined, user: {id?: unknown; inserted?: unknown}|null|undefined, roles: readonly string[]) {
  if ((intent!=='register' && intent!=='help') || user?.inserted!==true ||
      !isFirstRoleTourCustomer(roles) || readFirstRoleTour(user.id)) return;
  write(user.id,{step:0,completed:false,showMenu:true});
}

export function markFirstRoleTourTopic(id:string,from:number,item:number) {
  const state=readFirstRoleTour(id);
  if(!state||state.completed||state.step!==from||!Number.isInteger(item)||item<0||item>=firstRoleTourTopicCounts[from])return;
  const visited=(state.visited??0)|(1<<item);
  if(visited!==(state.visited??0))write(id,{...state,visited});
}
export function readyForNextFirstRoleTour(state:FirstRoleTourState) {
  return (state.visited??0)===((1<<firstRoleTourTopicCounts[state.step])-1);
}

export function advanceFirstRoleTour(id: string, from: number, direction: 'back' | 'next') {
  const state=readFirstRoleTour(id);
  if(!state || state.completed || state.step!==from)return;
  if(direction==='back' && from===0)return;
  if(direction==='next' && !readyForNextFirstRoleTour(state))return;
  if(direction==='next' && from===firstRoleTourStepCount-1)
    write(id,{step:from,completed:true,showMenu:state.showMenu});
  else write(id,{step:from+(direction==='back'?-1:1),completed:false,showMenu:state.showMenu});
}

export function setFirstRoleTourMenu(id: string, showMenu: boolean) {
  const state=readFirstRoleTour(id);
  if(state?.completed)write(id,{...state,showMenu});
}

// This gates onboarding UX only, never service authorization. Help and legal paths stay reachable.
const firstTourOpenSections = new Set(['sos','new','orders','support','help','rules','privacy','offer','appeal','profile','menu','notifications']);
export function firstRoleTourRequiredHere(pending:boolean, section?:string) {
  return pending && (!section || !firstTourOpenSections.has(section));
}
