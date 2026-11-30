import type {Db} from '../db/index.ts';
import {bad,forbidden,type Router,type AuthedCtx} from './router.ts';
import {locateOwnerAttentionExternalCost} from '../services/ownerAttentionExternalCosts.ts';

/** Explicitly wire only with both financial read and owner attention enabled.
 * Returns navigation context, not a financial report or authorization token.
 */
export function registerOwnerAttentionExternalCostRoutes(r:Router,db:Db,enabled:()=>boolean){
  r.get('/api/admin/owner-attention/external-cost/:id',['admin'],(c:AuthedCtx)=>{
    if(!enabled())throw forbidden();
    if(c.query.toString())throw bad('invalid_query');
    return locateOwnerAttentionExternalCost(db,c.user,c.params.id);
  });
}
