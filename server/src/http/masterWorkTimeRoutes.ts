import type { Db } from '../db/index.ts';
import { bad, type Router, type AuthedCtx } from './router.ts';
import { readMasterWorkTime } from '../services/masterWorkTimeRead.ts';
import { masterWorkTimeDto } from '../services/masterWorkTimeDto.ts';

// Intentionally unmounted. Separate release flag required for actual wiring.
export function registerMasterWorkTimeRoutes(r:Router,db:Db,enabled=false, onsiteEnabled=false) {
  if(!enabled)return;
  r.get('/api/performer/work-time/period',['master'],(c:AuthedCtx)=>{
    const seen=new Set<string>();
    c.query.forEach((_v,key)=>{
      if(!['fromDate','untilDate'].includes(key)||seen.has(key))
        throw bad('bad_work_period','Недопустимый или повторный параметр');
      seen.add(key);
    });
    const fromDate=c.query.get('fromDate'),untilDate=c.query.get('untilDate');
    if(!fromDate||!untilDate)throw bad('bad_work_period','Укажите обе даты');
    return readMasterWorkTime(db,c.user.id,fromDate,untilDate,onsiteEnabled)
      .then(source=>({...source,presentation:masterWorkTimeDto(source)}));
  });
}
