import {createGuestAnalytics,type GuestServiceId} from './guestAnalytics.ts';

// These are the literal existing public destinations. Never send the hash,
// query, link text, vehicle identifiers or arbitrary route fragments.
const routes:Readonly<Record<string,GuestServiceId>>=Object.freeze({
  '#/explore/van':'van',
  '#/explore/tow':'tow',
  '#/explore/sto':'sto',
  '#/explore/ecu':'ecu',
  '#/explore/consult':'consult',
  '#/explore/parts':'parts',
  '#/explore/insurance':'insurance',
  '#/explore/inspection':'inspection',
  '#/explore/sos':'sos',
  '#/explore/air':'driver_air',
});
export function guestSectionForHref(href:string|null):GuestServiceId|null{
  return href!==null&&Object.prototype.hasOwnProperty.call(routes,href)?routes[href]:null;
}
export interface GuestClickEnvironment {
  eligible:()=>boolean;
  currentHash:()=>string;
  /** Same-origin transport; never pass application auth tokens. */
  post:(action:'consent'|'events'|'revoke',body:unknown)=>Promise<unknown>;
  randomId:()=>string;
  now:()=>number;
}
export function createGuestClickBinding(d:GuestClickEnvironment){
  const client=createGuestAnalytics(d);
  function click(href:string|null){
    if(!d.eligible()||!['','#','#/'].includes(d.currentHash()))return false;
    const service=guestSectionForHref(href);
    if(!service)return false;
    const chain=client.newChain();
    if(!chain||!client.observe(service,'click',chain))return false;
    // Do not await, cancel, delay or redirect the existing click.
    void client.flush();
    return true;
  }
  return {consent:client.consent,stop:client.stop,flush:client.flush,click};
}

/** Call only from a future approved, explicit analytics opt-in control.
 * No auto-start, storage, timers, DOM mutation, auth interception or navigation changes.
 * Caller must stop on opt-out/identity transition; network failure is isolated.
 */
export function createBrowserGuestClickBinding(eligible:()=>boolean){
  const binding=createGuestClickBinding({
    eligible:()=>eligible()&&location.protocol==='https:'&&
      !(window as unknown as {TrakSOSNative?:unknown}).TrakSOSNative&&
      navigator.doNotTrack!=='1'&&!(navigator as Navigator&{globalPrivacyControl?:boolean}).globalPrivacyControl,
    currentHash:()=>location.hash,
    randomId:()=>crypto.randomUUID(),
    now:()=>Date.now(),
    post:async(action,body)=>{
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),5000);
      try{
        const response=await fetch('/api/public/analytics/'+action,{
          method:'POST',credentials:'omit',mode:'same-origin',redirect:'error',
          cache:'no-store',headers:{'content-type':'application/json'},
          body:JSON.stringify(body),signal:controller.signal,
        });
        if(!response.ok)throw Error('Analytics request unavailable');
        return await response.json();
      }finally{clearTimeout(timer);}
    },
  });
  let attached=false;
  function onClick(event:MouseEvent){
    if(!event.isTrusted||event.button!==0||event.ctrlKey||event.altKey||event.metaKey||event.shiftKey)return;
    const target=event.target;
    if(!(target instanceof Element))return;
    const anchor=target.closest('a[href]');
    if(!anchor||anchor.hasAttribute('download')||anchor.getAttribute('target')&&anchor.getAttribute('target')!=='_self')return;
    binding.click(anchor.getAttribute('href'));
  }
  async function consent(revision:string){
    if(!await binding.consent(revision))return false;
    if(!attached){document.addEventListener('click',onClick,true);attached=true;}
    return true;
  }
  async function stop(){
    if(attached){document.removeEventListener('click',onClick,true);attached=false;}
    return binding.stop();
  }
  return {consent,stop,flush:binding.flush};
}
