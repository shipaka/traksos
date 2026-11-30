const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export type RecoveryGroup=Readonly<{id:string;createdAt:string;vehicleCount:number}>;
export type RecoveryPage=Readonly<{items:readonly RecoveryGroup[];nextCursor:string|null}>;
export function decodeInsuranceGroupCapability(raw:unknown):{enabled:true;maxVehicles:number}|null{
  if(!record(raw)||!exact(raw,['enabled','maxVehicles'])||raw.enabled!==true||
    typeof raw.maxVehicles!=='number'||!Number.isSafeInteger(raw.maxVehicles)||raw.maxVehicles<1)return null;
  return {enabled:true,maxVehicles:raw.maxVehicles};
}
export function decodeInsuranceRecoveryPage(raw:unknown,before:string|null=null):RecoveryPage|null{
  if(!record(raw)||!exact(raw,['items','nextCursor'])||!Array.isArray(raw.items)||raw.items.length>30)return null;
  const items:RecoveryGroup[]=[];
  const seen=new Set<string>();
  for(const item of raw.items){
    if(!record(item)||!exact(item,['id','createdAt','vehicleCount'])||!uuid(item.id)||item.id===before||seen.has(item.id)||
      typeof item.createdAt!=='string'||!Number.isFinite(Date.parse(item.createdAt))||
      typeof item.vehicleCount!=='number'||!Number.isSafeInteger(item.vehicleCount)||item.vehicleCount<1)return null;
    seen.add(item.id);items.push({id:item.id,createdAt:item.createdAt,vehicleCount:item.vehicleCount});
  }
  if(raw.nextCursor!==null&&(!uuid(raw.nextCursor)||items.length!==30||raw.nextCursor!==items[items.length-1]?.id))return null;
  return {items,nextCursor:raw.nextCursor as string|null};
}
