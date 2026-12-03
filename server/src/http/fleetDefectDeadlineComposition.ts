import type {Db} from '../db/index.ts';
import type {Router} from './router.ts';
import {FleetDefectDeadlineReport,type DefectDeadlineSource} from '../services/fleetDefectDeadlineReport.ts';
import {FleetDefectDeadlineAuthority,bindDefectDeadlineSource,type DefectDeadlineGrantProvider} from '../services/fleetDefectDeadlineAuthority.ts';
import {bindDefectDeadlineSession,withDefectDeadlineSession} from '../services/fleetDefectDeadlineSession.ts';
import {createCanonicalDefectDeadlineSource,type DeadlineCanonicalFactory} from '../services/fleetDefectDeadlineCanonicalSource.ts';
import {registerFleetDefectDeadlineCapability} from './fleetDefectDeadlineCapability.ts';
import {registerFleetDefectDeadlineRoutes} from './fleetDefectDeadlineRoutes.ts';

type Options={enabled?:boolean;staffPilotEnabled?:boolean;source?:DefectDeadlineSource;canonicalFactory?:DeadlineCanonicalFactory;grants?:DefectDeadlineGrantProvider;
  clock?:()=>number};
// Host opts in only after canonical source/schema, independent grant writer
// and actual session certification are ready. Never infer readiness from PG.
export function composeFleetDefectDeadlineRoutes(router:Router,db:Db,options:Options={}){
  if(options.enabled!==true||options.staffPilotEnabled!==true||db.driver!=='pg'||!options.grants||!!options.source===!!options.canonicalFactory)
    return false;
  const authority=new FleetDefectDeadlineAuthority(withDefectDeadlineSession(options.grants));
  const source=options.canonicalFactory?createCanonicalDefectDeadlineSource(options.canonicalFactory,authority):options.source!;
  registerFleetDefectDeadlineRoutes(router,new FleetDefectDeadlineReport(db,
    bindDefectDeadlineSource(source,authority),authority,options.clock),c=>bindDefectDeadlineSession(c.user,c.headers?.authorization));
  registerFleetDefectDeadlineCapability(router,db,authority);
  return true; // registered, not a per-user capability or release approval
}
