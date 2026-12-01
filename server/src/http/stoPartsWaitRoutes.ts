import {bad,forbidden,type AuthedCtx,type Router} from './router.ts';
import {isWaitId} from '../domain/stoPartsWait.ts';
import type {StoPartsWait} from '../services/stoPartsWait.ts';
const base='/api/sto-parts-wait/:bookingId';
function check(c:AuthedCtx,role:string){
  if(!c.user||c.user.status!=='active'||!c.user.roles.includes(role))throw forbidden();
  if(c.query.size||!isWaitId(c.params.bookingId))throw bad('sto_wait_invalid_request');
}
export function registerStoPartsWaitRoutes(r:Router,wait:StoPartsWait){
  r.get(base+'/station',['service'],(c:AuthedCtx)=>{check(c,'service');return wait.read(c.user,c.params.bookingId,'station');});
  r.get(base+'/customer',['client'],(c:AuthedCtx)=>{check(c,'client');return wait.read(c.user,c.params.bookingId,'customer');});
  r.post(base+'/station',['service'],(c:AuthedCtx)=>{check(c,'service');return wait.update(c.user,c.params.bookingId,c.body);});
}
