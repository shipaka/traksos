import {get,getToken,onEvent,post} from '../api.ts';
import {MasterNextWorkCabinetRoot,selectedOrderFromHash,type ParentMasterScope,type CabinetRootPolicy} from './masterNextWorkCabinetRoot.ts';

/** Construct only once in the canonical authenticated root. Parent scope
 * comes from live /api/me and a monotonic authority generation, never localStorage. */
export function createMasterNextWorkBrowserRoot(scope:()=>ParentMasterScope|null,policy:CabinetRootPolicy){
  return new MasterNextWorkCabinetRoot({
    scope,token:getToken,
    foreground:()=>document.visibilityState==='visible',
    online:()=>navigator.onLine,
    outsideSandbox:()=>{try{return sessionStorage.getItem('traksos.sandboxMode')!=='1';}catch{return false;}},
    selectedOrder:()=>selectedOrderFromHash(location.hash),
    readMe:()=>get<unknown>('/api/me'),
    readOrder:id=>get<unknown>('/api/orders/'+encodeURIComponent(id)),
    readConsent:()=>get<unknown>('/api/performer/next-work-consent'),
    readHint:b=>post<unknown>('/api/performer/next-work-hint',b),
    wall:Date.now,mono:()=>performance.now()
  },Object.freeze({...policy}));
}
export function attachMasterNextWorkBrowserRoot(runtime:MasterNextWorkCabinetRoot){
  return runtime.attach(window,document,fn=>onEvent(fn));
}
