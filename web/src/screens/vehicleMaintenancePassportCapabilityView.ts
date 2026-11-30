const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function passportCapabilityPath(vehicleId:string){
  if(!uuid.test(vehicleId))return null;
  return '/api/vehicles/'+encodeURIComponent(vehicleId)+'/maintenance-passport/capability';
}
export function passportCapabilityEnabled(value:unknown){
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const v=value as Record<string,unknown>;
  return Object.keys(v).length===1&&Object.prototype.hasOwnProperty.call(v,'enabled')&&v.enabled===true;
}
export function passportCapabilityScope(sessionKey:string,ownerId:string,vehicleId:string){
  if(!sessionKey||!uuid.test(ownerId)||!uuid.test(vehicleId))return null;
  return JSON.stringify([sessionKey,ownerId,vehicleId]);
}
