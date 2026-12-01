import {z} from 'zod';
import type {Db} from '../db/index.ts';
import {bad,parse,type Router,type AuthedCtx} from './router.ts';
import {config} from '../config.ts';
import {readOwnerStaffActivity} from '../services/ownerStaffActivityRead.ts';
const base='/api/admin/owner-attention/staff-activity';
const dates=z.object({startDay:z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDayExclusive:z.string().regex(/^\d{4}-\d{2}-\d{2}$/)}).strict();
function day(s:string){
  const n=Date.parse(s+'T00:00:00Z');
  if(!Number.isFinite(n)||new Date(n).toISOString().slice(0,10)!==s)throw bad('invalid_activity_day');
  return n;
}
export function registerOwnerStaffActivity(r:Router,db:Db,enabled=false,now=()=>Date.now()){
  const available=enabled===true&&db.driver==='pg'&&!config.sandboxInstance;
  r.get(base+'/availability',['admin'],(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');return {available};
  });
  if(!available)return;
  r.post(base+'/report',['admin'],(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    const b=parse(dates,c.body);
    return readOwnerStaffActivity(db,c.user,{startMs:day(b.startDay),endMs:day(b.endDayExclusive)},now);
  });
}
