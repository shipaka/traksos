import type {Router,AuthedCtx} from './router.ts';
import {bad} from './router.ts';
import type {FleetOwnStockStore} from '../services/fleetOwnStockStore.ts';
import type {FleetProcurementStore} from '../services/fleetProcurementStore.ts';
// Deliberately not registered in app.ts. Require verified ACL, catalog,
// budget and receipt adapters plus reviewed migrations before activation.
export function registerFleetStockProcurementRoutes(router:Router,stock:FleetOwnStockStore,purchases:FleetProcurementStore){
  const root='/api/fleet/organizations/:organizationId';
  const sku=root+'/stock/:skuId',purchase=root+'/procurement/:requestId';
  const s=(c:AuthedCtx)=>({organizationId:c.params.organizationId,skuId:c.params.skuId});
  const p=(c:AuthedCtx)=>({organizationId:c.params.organizationId,requestId:c.params.requestId});
  router.get(sku,true,(c:AuthedCtx)=>stock.read(c.user,s(c)));
  router.get(sku+'/history',true,(c:AuthedCtx)=>{
    const v=c.query.getAll('before');
    if(v.length>1||(v.length===1&&!/^\d{1,5}$/.test(v[0])))throw bad('invalid_stock_history_request');
    return stock.history(c.user,{...s(c),before:v.length?Number(v[0]):10001});
  });
  router.post(sku+'/events',true,(c:AuthedCtx)=>stock.append(c.user,s(c),c.body));
  router.get(purchase,true,(c:AuthedCtx)=>purchases.read(c.user,p(c)));
  router.post(purchase+'/events',true,(c:AuthedCtx)=>purchases.append(c.user,p(c),c.body));
}
