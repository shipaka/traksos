// #335: read-only access to the existing durable operation journal.
import { z } from 'zod';
import type { Db } from '../db/index.ts';
import { bad, parse, type Router, type AuthedCtx } from './router.ts';
import { IncidentAdminRead } from '../services/incidentAdminRead.ts';
import type { IncidentDeadlinePilotStatus } from '../services/incidentDeadlinePilot.ts';

const componentSchema=z.enum(['web','android','backend','orders','payments','payouts','refunds',
  'sms','push','telephony','insurance','external_api','worker']);
const scopeSchema=z.enum(['open','history']);
function validateQuery(query:URLSearchParams,allowed:readonly string[]){
  const seen=new Set<string>();
  query.forEach((_value,key)=>{
    if(!allowed.includes(key)||seen.has(key))throw bad('incident_invalid_filter');
    seen.add(key);
  });
}
function readLimit(query:URLSearchParams){
  const value=query.get('limit');
  if(value===null)return 100;
  if(!/^[1-9][0-9]{0,2}$/.test(value)||Number(value)>200)throw bad('incident_invalid_limit');
  return Number(value);
}

/** No write, retry, reconciliation or caller-supplied actor routes.
 * The service revalidates the live admin role in the same DB transaction. */
export function registerIncidentAdminRoutes(r:Router,db:Db,status?:()=>IncidentDeadlinePilotStatus){
  const incidents=new IncidentAdminRead(db);
  r.get('/api/admin/operation-incidents',['admin'],async(c:AuthedCtx)=>{
    validateQuery(c.query,['scope','component','correlationId','limit']);
    const component=c.query.get('component');
    const correlationId=c.query.get('correlationId');
    const list=await incidents.list(c.user,{
      scope:parse(scopeSchema,c.query.get('scope')??'open'),
      component:component===null?undefined:parse(componentSchema,component),
      correlationId:correlationId??undefined,
      limit:readLimit(c.query),
    });
    // Only after the canonical read's live admin authorization succeeds.
    return {...list,monitor:status?.()??{state:'not_configured',inFlight:false,last:null}};
  });
  r.get('/api/admin/operation-incidents/:correlationId',['admin'],(c:AuthedCtx)=>{
    validateQuery(c.query,['limit']);
    return incidents.detail(c.user,c.params.correlationId,readLimit(c.query));
  });
}
