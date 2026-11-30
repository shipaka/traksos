export type FleetCostWindow={from:string;toExclusive:string};
export type FleetCostSelection={vehicleIds:string[];periods:[FleetCostWindow,FleetCostWindow]};
export type FleetCostVehicleOption={id:string;label:string};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const day=(s:string)=>{
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return NaN;
  const t=Date.parse(s+'T00:00:00Z');
  return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?t/86400000:NaN;
};
export function buildFleetCostSelection(ids:readonly string[],allowed:readonly string[],periods:readonly FleetCostWindow[]):FleetCostSelection|null{
  if(ids.length<1||ids.length>100||new Set(ids).size!==ids.length||
      ids.some(id=>!uuid.test(id)||!allowed.includes(id))||periods.length!==2)return null;
  const [a,b]=periods;
  const [af,at,bf,bt]=[a.from,a.toExclusive,b.from,b.toExclusive].map(day);
  if(![af,at,bf,bt].every(Number.isFinite)||at-af<1||at-af>366||at-af!==bt-bf||at>bf)return null;
  return {vehicleIds:[...ids],periods:[{from:a.from,toExclusive:a.toExclusive},{from:b.from,toExclusive:b.toExclusive}]};
}
export function fleetCostSelectionScope(sessionKey:string,vehicles:readonly FleetCostVehicleOption[]){
  return JSON.stringify([sessionKey,[...new Set(vehicles.map(v=>v.id))].sort()]);
}
