import {stoDeliveryRows,type StoDeliveryState} from '../stoDeliveryStatus.ts';
export type StoDeskDeliveryFilter='all'|StoDeliveryState;
export type StoDeskMode='req'|'repair'|'ready'|'done';
type StoDeskBucket=StoDeskMode|'expected';
type Booking={id:unknown;status?:unknown;number?:unknown};
export function stoDeskDeliveryRows<T extends Booking>(rows:T[],filter:StoDeskDeliveryFilter):T[]{
  return filter==='all'?rows:stoDeliveryRows(rows,filter);
}
export function stoSelectedRow<T extends Booking>(rows:T[],chosen:string):T|undefined{
  return chosen?rows.find(row=>String(row.id)===chosen):rows[0];
}
export function stoMovedSelection<T extends Booking>(buckets:Record<StoDeskBucket,T[]>,chosen:string):{mode:StoDeskBucket;row:T}|null{
  if(!chosen)return null;
  for(const mode of ['req','repair','ready','done','expected'] as const){
    const row=buckets[mode].find(item=>String(item.id)===chosen);
    if(row)return {mode,row};
  }
  return null;
}
