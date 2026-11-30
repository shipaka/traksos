import { createHash } from 'node:crypto';

const CARGO=['tractor','semitrailer','coupling','truck12','bus','special'] as const;
const NEED=['electric','air','engine','gearbox','brakes','chassis','tires','hydraulics','ecu','heater','autonomous','other'] as const;
type Cargo=typeof CARGO[number];
type Need=typeof NEED[number];
export type TechnicalView={transportedKind:Cargo|null;requestedRepairCategory:Need|null};

/** Only fixed vocabulary from the canonical order/booking. Requested category
 * is not a diagnosis. Never copy description, comments, model free text, VIN,
 * registration plates, images, contacts, locations or financial values. */
export function technicalView(cargo:unknown,need:unknown):TechnicalView{
  return {
    transportedKind:typeof cargo==='string'&&CARGO.includes(cargo as Cargo)?cargo as Cargo:null,
    requestedRepairCategory:typeof need==='string'&&NEED.includes(need as Need)?need as Need:null,
  };
}
export function technicalFingerprint(basisId:string,view:TechnicalView){
  return createHash('sha256').update(JSON.stringify([
    'tow-service-technical-v1',basisId,view.transportedKind,view.requestedRepairCategory,
  ])).digest('hex');
}
