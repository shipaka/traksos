import { z } from 'zod';
import { forbidden,parse,type Router,type AuthedCtx } from './router.ts';
import { normalizeEcuIdentifier } from '../domain/techbaseEcuLookup.ts';
import type { TechbaseEcuAtomicSearch } from '../services/techbaseEcuAtomicSearch.ts';
const id=z.string().max(80).refine(v=>normalizeEcuIdentifier(v)!==null);
const query=z.object({manufacturer:id,partNumber:id,revision:id.optional()}).strict();
function bearer(c:AuthedCtx){
  const value=c.headers.authorization;
  if(typeof value!=='string'||!value.startsWith('Bearer ')||value.length<=7)throw forbidden();
  return value.slice(7);
}
/** Replacement registrar, NOT registered alongside the existing split route.
 * Production composition requires schema/rights/budget approval. */
export function registerTechbaseEcuAtomicRoutes(r:Router,service:TechbaseEcuAtomicSearch){
  r.post('/api/techbase/ecu-search',true,(c:AuthedCtx)=>
    service.search(c.user,bearer(c),c.ip,parse(query,c.body)));
}
