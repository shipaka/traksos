import type {Db} from '../db/index.ts';
import {type Router,type AuthedCtx,HttpError} from './router.ts';
import {sha256} from '../util.ts';
import type {RoadConnectivityNotes,ConnectivityPolicy} from '../services/roadConnectivityNotes.ts';
import {RoadConnectivitySharing} from '../services/roadConnectivitySharing.ts';
export function registerRoadConnectivitySharingRoutes(r:Router,db:Db,notes:RoadConnectivityNotes,
  policy:ConnectivityPolicy,now?:()=>Date){
  const svc=new RoadConnectivitySharing(db,notes,policy,now);
  const session=(c:AuthedCtx)=>{
    const h=c.headers.authorization;
    if(typeof h!=='string'||!h.startsWith('Bearer ')||h.length<=7)throw new HttpError(401,'unauthorized');
    return sha256(h.slice(7));
  };
  r.get('/api/orders/:id/road-connectivity/sharing',true,(c:AuthedCtx)=>svc.own(c.user.id,c.params.id,session(c)));
  r.post('/api/orders/:id/road-connectivity/sharing/:noteId',true,(c:AuthedCtx)=>
    svc.decide(c.user.id,c.params.id,session(c),c.params.noteId,c.body));
  r.get('/api/orders/:id/road-connectivity/performer',true,(c:AuthedCtx)=>
    svc.recipient(c.user.id,c.params.id,session(c)));
}
