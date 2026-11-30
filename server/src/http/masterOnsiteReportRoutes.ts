import type {Db} from '../db/index.ts';
import {bad,type Router,type AuthedCtx} from './router.ts';
import {appendOnsiteReport,listOnsiteReports} from '../services/masterOnsiteReport.ts';

export function registerMasterOnsiteReportRoutes(r:Router,db:Db,enabled=false){
  if(!enabled)return;
  const path='/api/performer/orders/:orderId/onsite-reports';
  r.get(path,['master'],(c:AuthedCtx)=>{
    if(c.query.size!==0)throw bad('bad_onsite_report');
    return listOnsiteReports(db,c.user.id,c.params.orderId);
  });
  r.post(path,['master'],(c:AuthedCtx)=>{
    if(c.query.size!==0)throw bad('bad_onsite_report');
    return appendOnsiteReport(db,c.user.id,c.params.orderId,c.body);
  });
}
