import type {Router,AuthedCtx} from './router.ts';
import {bad} from './router.ts';
import type {VehicleTechnicalHistoryReport} from '../services/vehicleTechnicalHistoryReport.ts';
export function registerVehicleTechnicalHistoryRoutes(r:Router,service?:VehicleTechnicalHistoryReport){
  if(!service)return false;
  r.get('/api/fleet/organizations/:organizationId/vehicles/:vehicleId/technical-history',true,(c:AuthedCtx)=>{
    const from=c.query.getAll('fromMs'),to=c.query.getAll('toMs');
    if(from.length!==1||to.length!==1||!/^[0-9]{1,16}$/.test(from[0])||!/^[0-9]{1,16}$/.test(to[0])||
      [...c.query.keys()].some(k=>k!=='fromMs'&&k!=='toMs'))throw bad('invalid_vehicle_technical_history_period');
    return service.read(c.user,{organizationId:c.params.organizationId,vehicleId:c.params.vehicleId,fromMs:Number(from[0]),toMs:Number(to[0])});
  });return true;
}
