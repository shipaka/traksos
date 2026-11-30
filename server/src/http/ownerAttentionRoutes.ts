import type {Db} from '../db/index.ts';
import {bad,forbidden,type Router,type AuthedCtx} from './router.ts';
import {readOwnerOperationalSources} from '../services/ownerAttentionDisputes.ts';
import type {OwnerAttentionExtraOptions} from '../services/ownerAttentionExtraSources.ts';

export type OwnerAttentionPolicy={enabled:boolean;includeInvoiceDocuments?:boolean}&OwnerAttentionExtraOptions;
const path='/api/admin/owner-attention';
function noQuery(c:AuthedCtx){
  if(c.query.toString())throw bad('invalid_query','Параметры запроса не поддерживаются');
}
export function registerOwnerAttentionRoutes(r:Router,db:Db,policy?:OwnerAttentionPolicy,invoiceEnabled=false){
  const enabled=policy?.enabled===true&&db.driver==='pg';
  const options={includeInvoiceDocuments:invoiceEnabled&&policy?.includeInvoiceDocuments===true,
    includePayoutReview:policy?.includePayoutReview===true,includeIncidentReview:policy?.includeIncidentReview===true,
    technicalMaxAgeMs:policy?.technicalMaxAgeMs};
  r.get(path+'/capability',['admin'],async(c:AuthedCtx)=>{
    noQuery(c);
    if(c.user.status!=='active'||!c.user.roles.includes('admin'))throw forbidden();
    if(!enabled)return {enabled:false};
    return db.tx(async q=>{
      const live=await q.one("select id from users where id=$1 and status='active' and deleted_at is null"+
        " and 'admin'=any(roles) and (admin_preview_until is null or admin_preview_until>now()) for share",[c.user.id]);
      if(!live)throw forbidden();
      return {enabled:true};
    });
  });
  r.get(path,['admin'],(c:AuthedCtx)=>{
    noQuery(c);
    if(!enabled)throw forbidden('Рабочая очередь не подключена');
    return readOwnerOperationalSources(db,c.user,options);
  });
}
