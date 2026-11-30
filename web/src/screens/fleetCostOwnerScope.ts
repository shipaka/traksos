import type {FleetCostVehicleOption} from './fleetCostSelection.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
type Identity={id:string;roles:string[];owner_id:string|null};
export function fleetCostOwnerScope(me:Identity|null,mode:string):string|null{
  if(!me||mode!=='client'||!uuid.test(me.id)||me.owner_id!==null||
    !Array.isArray(me.roles)||!me.roles.includes('client')||me.roles.includes('driver'))return null;
  return JSON.stringify([me.id,mode,[...new Set(me.roles)].sort()]);
}
// Use only the current authenticated fleet response; never a cached garage
// from another owner or a partially malformed list.
export function fleetCostOwnerVehicles(raw:unknown):FleetCostVehicleOption[]|null{
  if(!Array.isArray(raw))return null;
  const seen=new Set<string>(),result:FleetCostVehicleOption[]=[];
  for(const item of raw){
    if(!item||typeof item!=='object'||Array.isArray(item))return null;
    const {id,brand,model,plate}=item as Record<string,unknown>;
    if(typeof id!=='string'||!uuid.test(id)||seen.has(id))return null;
    if(typeof brand!=='string'||!brand.trim()||brand.length>160||
      (model!=null&&(typeof model!=='string'||model.length>160))||
      (plate!=null&&(typeof plate!=='string'||plate.length>80)))return null;
    seen.add(id);
    result.push({id,label:[brand,model,plate].filter(v=>typeof v==='string'&&v.trim()).join(' · ')});
  }
  return result;
}
