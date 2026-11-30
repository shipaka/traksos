import type {Db} from '../db/index.ts';
import {bad,forbidden,type Router,type AuthedCtx} from './router.ts';

export function registerMasterWorkTimeCapability(r:Router,db:Db,enabled=false){
  r.get('/api/performer/work-time/capability',['master'],async(c:AuthedCtx)=>{
    if(c.query.size!==0)throw bad('bad_work_period');
    if(!enabled||db.driver!=='pg')return {version:1,enabled:false};
    const live=await db.one(`select id from users where id=$1::uuid
      and status='active' and deleted_at is null and 'master'=any(roles)`,[c.user.id]);
    if(!live)throw forbidden();
    return {version:1,enabled:true};
  });
}
