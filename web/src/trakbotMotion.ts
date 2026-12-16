import {useSyncExternalStore} from 'react';

const EVENT='traksos-trakbot-motion';
const reduced='(prefers-reduced-motion: reduce)';
const key=(account:string)=>'traksos.trakbotStill:'+account;
export function readTrakBotStill(account:string|undefined){
 try{return !!account&&localStorage.getItem(key(account))==='1';}catch{return false;}
}
export function applyTrakBotStill(still:boolean){
 document.documentElement.classList.toggle('trakbot-still',still);
 window.dispatchEvent(new Event(EVENT));
}
export function saveTrakBotStill(account:string,still:boolean){
 try{localStorage.setItem(key(account),still?'1':'0');}catch{/* same-tab change still applies */}
 applyTrakBotStill(still);
}
const snapshot=()=>!document.documentElement.classList.contains('trakbot-still')&&
 !document.documentElement.classList.contains('traksos-reduced-motion')&&!window.matchMedia?.(reduced)?.matches;
const subscribe=(cb:()=>void)=>{
 const m=window.matchMedia?.(reduced);
 window.addEventListener(EVENT,cb);
 m?.addEventListener?.('change',cb);
 return ()=>{window.removeEventListener(EVENT,cb);m?.removeEventListener?.('change',cb);};
};
export function notifyTrakBotMotion(){window.dispatchEvent(new Event(EVENT));}
export const useTrakBotMotion=()=>useSyncExternalStore(subscribe,snapshot,()=>false);
