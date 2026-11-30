// #336: opt-in read-only overview; no caller-defined source or policy parameters.
import type { Db } from '../db/index.ts';
import { bad, type Router, type AuthedCtx } from './router.ts';
import { TechnicalOverview, type TechnicalOverviewOptions } from '../services/technicalOverview.ts';

export function registerTechnicalOverviewRoutes(router:Router,db:Db,now:()=>Date,options:TechnicalOverviewOptions){
  const overview=new TechnicalOverview(db,options);
  router.get('/api/admin/technical-overview',['admin'],(c:AuthedCtx)=>{
    if([...c.query.keys()].length)throw bad('technical_invalid_filter');
    return overview.read(c.user,now().getTime());
  });
}
