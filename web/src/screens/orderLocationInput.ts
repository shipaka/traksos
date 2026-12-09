// UI-only location validation: no automatic tariff selection or vehicle-position proof.
export type OrderGps={lat:number;lng:number;accuracy:number};
export function readOrderGps(coords:{latitude:number;longitude:number;accuracy:number}):OrderGps|null {
  const {latitude:lat,longitude:lng,accuracy}=coords;
  return Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lng)&&Math.abs(lng)<=180&&Number.isFinite(accuracy)&&accuracy>=0
    ? {lat,lng,accuracy}:null;
}
export function requiresPointConfirmation(point:OrderGps):boolean {
  // Conservative UI threshold, not a statement of survey accuracy.
  return point.accuracy>100;
}
export function sameOrderAddress(a:string,b:string):boolean {
  return a.trim().replace(/\s+/g,' ')===b.trim().replace(/\s+/g,' ');
}
export function validRoadKm(raw:string):boolean {
  if(!raw.trim())return true;
  const normalized=raw.trim().replace(',','.');
  if(!/^\d+(?:\.\d)?$/.test(normalized))return false;
  const value=Number(normalized);
  return Number.isFinite(value)&&value>=0&&value<=15000;
}
