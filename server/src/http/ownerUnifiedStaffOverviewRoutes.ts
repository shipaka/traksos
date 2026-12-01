import type {Db} from '../db/index.ts';
import {bad,forbidden,type Router,type AuthedCtx} from './router.ts';
import {config} from '../config.ts';
import {readStaffOverview,sourcesForRole,type StaffOverviewPolicy} from '../services/ownerUnifiedStaffOverview.ts';

export function registerOwnerUnifiedStaffOverview(r:Router,db:Db,policy?:StaffOverviewPolicy){
  // No request-provided source flags or SLA values.
  const enabled=policy?.enabled===true&&db.driver==='pg'&&!config.sandboxInstance;
  const p=enabled&&policy?structuredClone(policy):null;
  r.get('/api/mod/owner-attention/overview/capability',['admin','moderator'],(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');
    return {enabled:!!p&&((c.user.roles.includes('admin')&&sourcesForRole('admin',p).length>0)||
      (c.user.roles.includes('moderator')&&sourcesForRole('moderator',p).length>0))};
  });
  if(!p)return;
  r.get('/api/admin/owner-attention/overview',['admin'],(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');if(!sourcesForRole('admin',p).length)throw forbidden();
    return readStaffOverview(db,c.user,'admin',p);
  });
  r.get('/api/mod/owner-attention/overview',['moderator'],(c:AuthedCtx)=>{
    if(c.query.toString())throw bad('invalid_query');if(!sourcesForRole('moderator',p).length)throw forbidden();
    return readStaffOverview(db,c.user,'moderator',p);
  });
}
