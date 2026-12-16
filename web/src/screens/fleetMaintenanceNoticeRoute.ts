// Only exact vehicle identifiers, never a plate or another notice's order ID.
const vehicleId=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);

export function fleetMaintenanceNoticeRoute(id:unknown,roles:readonly string[],ownerId?:string|null):{path?:string;unavailable?:string}{
  if(ownerId||!roles.includes('client')||roles.includes('driver'))
    return {unavailable:'Сроки обслуживания доступны владельцу автопарка.'};
  if(!vehicleId(id))return {unavailable:'Не удалось определить машину из уведомления. Откройте автопарк.'};
  return {path:'fleet/'+id};
}

/** The route is a hint, not authorization. Match only a car from the current
 * owner's successfully read fleet list before opening its existing panel. */
export function fleetMaintenanceNoticeVehicle(id:unknown,cars:unknown):string|null {
  if(!vehicleId(id)||!Array.isArray(cars))return null;
  return cars.some(car=>car!==null&&typeof car==='object'&&car.id===id)?id:null;
}
