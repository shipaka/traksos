import type { Db } from '../db/index.ts';
import { type Router,type AuthedCtx,bad,forbidden } from './router.ts';
import { sha256 } from '../util.ts';
import { PlannedIntentRead } from '../services/plannedIntentRead.ts';

function actor(c:AuthedCtx){
  const token=/^Bearer ([^\s]+)$/i.exec(c.req.headers.authorization??'')?.[1];
  if(!token||token.length>4096)throw forbidden('Сессия больше не действует');
  return {id:c.user.id,sessionHash:sha256(token)};
}
/** Unmounted candidate; use only with the normal authenticated router. */
export function registerPlannedIntentReadRoutes(r:Router,options:{
  db:Db;enabled:boolean;sandbox:boolean;now?:()=>Date;
}){
  if(options.enabled!==true||options.sandbox!==false||options.db.driver!=='pg')return false;
  const read=new PlannedIntentRead(options.db,options.now);
  r.get('/api/planned-intents',['client','driver'],(c:AuthedCtx)=>{
    const from=c.query.getAll('from'),to=c.query.getAll('to');
    if(from.length!==1||to.length!==1||Array.from(c.query.keys()).some(k=>k!=='from'&&k!=='to'))
      throw bad('planned_read_range','Укажите период');
    return read.list(actor(c),from[0],to[0]);
  });
  r.get('/api/planned-intents/:id',['client','driver'],(c:AuthedCtx)=>read.detail(actor(c),c.params.id));
  return true;
}
