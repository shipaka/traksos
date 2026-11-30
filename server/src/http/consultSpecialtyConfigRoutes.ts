import type { Db } from '../db/index.ts';
import type { Router,AuthedCtx } from './router.ts';
import { ConsultSpecialtyConfig } from '../services/consultSpecialtyConfig.ts';

// Not mounted until actual dispatch and order consent are integrated.
export function registerConsultSpecialtyConfigRoutes(r:Router,db:Db,enabled=false) {
  if(!enabled)return;
  const config=new ConsultSpecialtyConfig(db);
  r.get('/api/admin/consult-specialty-tariff',['admin'],(c:AuthedCtx)=>config.adminRead(c.user.id));
  r.put('/api/admin/consult-specialty-tariff',['admin'],(c:AuthedCtx)=>config.adminWrite(c.user.id,c.body));
  r.get('/api/performer/remote-consultation',['master'],(c:AuthedCtx)=>config.masterRead(c.user.id));
  r.put('/api/performer/remote-consultation',['master'],(c:AuthedCtx)=>config.masterWrite(c.user.id,c.body));
}
