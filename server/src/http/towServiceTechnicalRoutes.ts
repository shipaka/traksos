import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { bad, conflict, forbidden, parse, type Router, type AuthedCtx } from './router.ts';
import { TowServiceTechnical } from '../services/towServiceTechnical.ts';

const id=z.string().uuid();
const scope=z.object({booking:id,tow:id}).strict();
const grant=z.object({decisionId:id,dataHash:z.string().regex(/^[a-f0-9]{64}$/),explicitConsent:z.literal(true)}).strict();
function params(c:AuthedCtx,role:'client'|'service'){
  if(c.query.toString())throw bad('handoff_unexpected_query');
  if(c.user.status!=='active'||!c.user.roles.includes(role)||(role==='client'&&c.user.owner_id!==null))throw forbidden();
  return parse(scope,c.params);
}
async function mapped<T>(fn:()=>Promise<T>){
  try{return await fn();}
  catch(e){
    const code=e instanceof Error?e.message:'';
    if(['handoff_scope_unavailable','handoff_decision_unavailable','handoff_disclosure_not_granted'].includes(code))throw forbidden();
    if(['handoff_destination_unconfirmed','handoff_technical_data_changed','handoff_technical_conflict',
      'handoff_technical_active','handoff_technical_empty'].includes(code))
      throw conflict(code,'Обновите сведения и проверьте согласие.');
    if((e as {code?:string})?.code==='23505')throw conflict('handoff_technical_conflict','Обновите карточку.');
    throw e;
  }
}
/** Requires its own opt-in in addition to the base handoff gate. */
export function registerTowServiceTechnicalRoutes(r:Router,db:Db,now:()=>Date,enabled:unknown=false){
  if(enabled!==true||db.driver!=='pg')return;
  const technical=new TowServiceTechnical(db,now);
  const path='/api/bookings/:booking/tow-handoff/:tow/technical';
  r.get(path+'/consent',['client'],(c:AuthedCtx)=>{
    const p=params(c,'client');
    return mapped(()=>technical.preview(c.user.id,p.booking,p.tow));
  });
  r.post(path+'/consent',['client'],(c:AuthedCtx)=>{
    const p=params(c,'client'),b=parse(grant,c.body);
    return mapped(()=>technical.grant(c.user.id,p.booking,p.tow,b.decisionId,b.dataHash,b.explicitConsent));
  });
  r.post('/api/tow-handoff/technical-consent/:id/revoke',['client'],(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('handoff_unexpected_query');
    if(c.user.status!=='active'||!c.user.roles.includes('client')||c.user.owner_id!==null)throw forbidden();
    parse(z.object({}).strict(),c.body);
    const decision=parse(id,c.params.id);
    return mapped(()=>technical.revoke(c.user.id,decision));
  });
  r.get(path,['service'],(c:AuthedCtx)=>{
    const p=params(c,'service');
    return mapped(()=>technical.read(c.user.id,p.booking,p.tow));
  });
}
