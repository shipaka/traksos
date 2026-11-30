import type { Db } from '../db/index.ts';
import { type Router, type AuthedCtx, HttpError } from './router.ts';
import { sha256 } from '../util.ts';
import { registerRoadConnectivitySharingRoutes } from './roadConnectivitySharingRoutes.ts';
import { RoadConnectivityNotes, type ConnectivityPolicy } from '../services/roadConnectivityNotes.ts';

// No registration on mini or without explicitly configured policy.
// Existing app authentication must run before either handler.
export function registerRoadConnectivityRoutes(router:Router,db:Db,
  policy?:ConnectivityPolicy,now?:()=>Date):boolean {
  if(!policy||db.driver!=='pg')return false;
  const notes=new RoadConnectivityNotes(db,policy,now);
  function session(c:AuthedCtx):string {
    const header=c.headers.authorization;
    if(typeof header!=='string'||!header.startsWith('Bearer ')||header.length<=7)
      throw new HttpError(401,'unauthorized');
    return sha256(header.slice(7));
  }
  router.get('/api/orders/:id/road-connectivity/capability',true,(c:AuthedCtx)=>
    notes.capability(c.user.id,c.params.id,session(c)));
  router.get('/api/orders/:id/road-connectivity/receipt/:noteId',true,(c:AuthedCtx)=>
    notes.lookupReceipt(c.user.id,c.params.id,session(c),c.params.noteId));
  router.post('/api/orders/:id/road-connectivity',true,(c:AuthedCtx)=>
    notes.record(c.user.id,c.params.id,session(c),c.body));
  if(policy.shareWithPerformer===true)registerRoadConnectivitySharingRoutes(router,db,notes,policy,now);
  return true;
}
