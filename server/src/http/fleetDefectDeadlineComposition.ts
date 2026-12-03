import type {Db} from '../db/index.ts';
import type {Router} from './router.ts';
import {FleetDefectDeadlineReport,type DefectDeadlineSource} from '../services/fleetDefectDeadlineReport.ts';
import {FleetDefectDeadlineAuthority,bindDefectDeadlineSource,type DefectDeadlineGrantProvider} from '../services/fleetDefectDeadlineAuthority.ts';
import {bindDefectDeadlineSession,withDefectDeadlineSession} from '../services/fleetDefectDeadlineSession.ts';
import {registerFleetDefectDeadlineRoutes} from './fleetDefectDeadlineRoutes.ts';

type Options={enabled?:boolean;staffPilotEnabled?:boolean;source?:DefectDeadlineSource;grants?:DefectDeadlineGrantProvider;
  clock?:()=>number};
// Host opts in only after canonical source/schema, independent grant writer
// and actual session certification are ready. Never infer readiness from PG.
export function composeFleetDefectDeadlineRoutes(router:Router,db:Db,options:Options={}){
  if(options.enabled!==true||options.staffPilotEnabled!==true||db.driver!=='pg'||!options.source||!options.grants)
    return false;
  const authority=new FleetDefectDeadlineAuthority(withDefectDeadlineSession(options.grants));
  registerFleetDefectDeadlineRoutes(router,new FleetDefectDeadlineReport(db,
    bindDefectDeadlineSource(options.source,authority),authority,options.clock),c=>bindDefectDeadlineSession(c.user,c.headers?.authorization));
  return true; // registered, not a per-user capability or release approval
}
