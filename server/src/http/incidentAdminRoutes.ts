// #335: read-only endpoints under the existing admin diagnostics namespace.
import {z} from 'zod';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {IncidentAdminRead} from '../services/incidentAdminRead.ts';
import type {Db} from '../db/index.ts';

const uuid=z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i).transform(v=>v.toLowerCase());
const limit=z.string().regex(/^[1-9][0-9]{0,2}$/).transform(Number).pipe(z.number().int().min(1).max(200)).optional();
const listQuery=z.object({
  scope:z.enum(['open','history']).default('open'),
  component:z.enum(['web','android','backend','orders','payments','payouts','refunds','sms','push',
    'telephony','insurance','external_api','worker']).optional(),
  correlationId:uuid.optional(),limit
}).strict();
const detailQuery=z.object({limit}).strict();

function queryFields(query:URLSearchParams,allowed:readonly string[]){
  const fields:Record<string,string>={};
  for(const [key,value] of query){
    if(!allowed.includes(key)||Object.hasOwn(fields,key))throw bad('incident_invalid_filter');
    fields[key]=value;
  }
  return fields;
}

export function registerIncidentAdminRoutes(r:Router,db:Db){
  const read=new IncidentAdminRead(db);
  r.get('/api/admin/diagnostics/operations',['admin'],(c:AuthedCtx)=>{
    const opts=parse(listQuery,queryFields(c.query,['scope','component','correlationId','limit']));
    return read.list(c.user,opts);
  });
  r.get('/api/admin/diagnostics/operations/:id',['admin'],(c:AuthedCtx)=>{
    const opts=parse(detailQuery,queryFields(c.query,['limit']));
    return read.detail(c.user,parse(uuid,c.params.id),opts.limit);
  });
}
