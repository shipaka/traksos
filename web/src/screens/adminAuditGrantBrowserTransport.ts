import {api,getToken} from '../api.ts';
import {createAdminAuditGrantTransport} from './adminAuditGrantTransport.ts';

/** Explicit composition only; not mounted in the live application.
 * Parent must rotate sessionGeneration on each auth/role/authority change.
 */
export function createAdminAuditGrantBrowserTransport(sessionGeneration:()=>string|null){
  return createAdminAuditGrantTransport({
    now:()=>Math.floor(performance.now()),sessionGeneration,bearer:getToken,
    request:(method,path,body)=>api<unknown>(method,path,body)
  });
}
