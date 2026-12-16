// Optional declared limits in centimetres. Absence is unknown, never unlimited.
export const STO_VEHICLE_TYPES=['tractor','trailer','road_train','rigid'] as const;
export type StoVehicleType=typeof STO_VEHICLE_TYPES[number];
export const STO_VEHICLE_LABELS:Record<StoVehicleType,string>={tractor:'Тягач',trailer:'Прицеп / полуприцеп',road_train:'Автопоезд',rigid:'Одиночный грузовик'};
export const STO_DIMENSIONS=['heightCm','widthCm','lengthCm'] as const;
export type StoDimension=typeof STO_DIMENSIONS[number];
export const STO_DIMENSION_LABELS:Record<StoDimension,string>={heightCm:'Высота',widthCm:'Ширина',lengthCm:'Длина'};
export type StoLimits={types:StoVehicleType[];heightCm:number|null;widthCm:number|null;lengthCm:number|null};
export type StoVehicleQuery={vehicleType?:StoVehicleType;heightCm?:number;widthCm?:number;lengthCm?:number};
export type StoFit='not_requested'|'unknown'|'declared_match'|'mismatch';
export function validStoDimension(v:unknown):v is number{
  return typeof v==='number'&&Number.isInteger(v)&&v>=1&&v<=10000;
}
export function normalizeStoLimits(raw:unknown):StoLimits {
  const x=raw&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:{};
  const types=Array.isArray(x.types)?STO_VEHICLE_TYPES.filter(t=>(x.types as unknown[]).includes(t)):[];
  return {types,heightCm:validStoDimension(x.heightCm)?x.heightCm:null,widthCm:validStoDimension(x.widthCm)?x.widthCm:null,lengthCm:validStoDimension(x.lengthCm)?x.lengthCm:null};
}
export function stoVehicleFit(raw:unknown,q:StoVehicleQuery):StoFit {
  const limits=normalizeStoLimits(raw);
  let asked=false,unknown=false;
  if(q.vehicleType){
    asked=true;
    if(!limits.types.length)unknown=true;
    else if(!limits.types.includes(q.vehicleType))return 'mismatch';
  }
  for(const key of STO_DIMENSIONS){
    const value=q[key];if(!validStoDimension(value))continue;
    asked=true;
    const max=limits[key];
    if(max===null)unknown=true;
    else if(value>max)return 'mismatch';
  }
  return !asked?'not_requested':unknown?'unknown':'declared_match';
}
