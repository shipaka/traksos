import type { Settings } from './defaults.ts';
import { estimate } from './pricing.ts';

// Remote competencies are explicit, not inferred from a roadside specialty.
export const consultSpecialties = ['electric','diag','air','autonomy','tyre','hydraulics'] as const;
export type ConsultSpecialty = typeof consultSpecialties[number];
const specialtySet = new Set<string>(consultSpecialties);
const object = (v:unknown): v is Record<string,unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const priceOk = (v:unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 100_000_000;
export type ConsultTariffPolicy = {
  revision:string;
  prices:Partial<Record<ConsultSpecialty,number>>;
};
export function parseConsultTariffPolicy(value:unknown):ConsultTariffPolicy {
  if(!object(value)||Object.keys(value).some(k=>k!=='revision'&&k!=='prices')||
      typeof value.revision!=='string'||!/^[a-zA-Z0-9._-]{1,80}$/.test(value.revision)||
      !object(value.prices)) throw new Error('invalid_consult_tariff_policy');
  const prices:ConsultTariffPolicy['prices']={};
  for(const [key,price] of Object.entries(value.prices)){
    if(!specialtySet.has(key)||!priceOk(price)) throw new Error('invalid_consult_tariff_policy');
    prices[key as ConsultSpecialty]=price;
  }
  return {revision:value.revision,prices};
}

export interface RemoteCapability {
  active:boolean;
  consultationEnabled:boolean;
  remoteSpecialties:readonly ConsultSpecialty[];
  availableForConsultation:boolean;
}
export function eligibleForRemoteConsultation(candidate:RemoteCapability,specialty:ConsultSpecialty):boolean {
  return specialtySet.has(specialty)&&candidate.active===true&&
    candidate.consultationEnabled===true&&candidate.availableForConsultation===true&&
    Array.isArray(candidate.remoteSpecialties)&&candidate.remoteSpecialties.includes(specialty);
}

export type ConsultQuoteConsent = {specialty:ConsultSpecialty; revision:string; total:number};
export function quoteSpecializedConsultation(pricing:Settings['pricing'], rawPolicy:unknown, specialty:unknown) {
  const policy=parseConsultTariffPolicy(rawPolicy);
  if(typeof specialty!=='string'||!specialtySet.has(specialty))
    throw new Error('invalid_consult_specialty');
  const selected=specialty as ConsultSpecialty;
  const price=Object.hasOwn(policy.prices,selected)?policy.prices[selected]:undefined;
  if(!priceOk(price)) return {state:'tariff_unavailable' as const,specialty:selected};
  // Existing fixed consultation estimate: no travel, hourly work, night or group multiplier.
  // Existing OrdersService treats the customer service fee as already included.
  const priced=estimate({...pricing,consult:{...pricing.consult,price}},
    {service:'consult',tier:'eco',zoneId:'phone',night:false,group:false});
  return {state:'priced' as const,specialty:selected,revision:policy.revision,
    currency:'RUB' as const,total:priced.callOut,additionalClientFee:0,
    estimate:priced,availability:'not_checked' as const};
}
export function validateConsultConsent(pricing:Settings['pricing'], policy:unknown,
    requestedSpecialty:ConsultSpecialty, consent:unknown) {
  const current=quoteSpecializedConsultation(pricing,policy,requestedSpecialty);
  if(current.state!=='priced') throw new Error('consult_tariff_unavailable');
  if(!object(consent)||Object.keys(consent).some(k=>!['specialty','revision','total'].includes(k))||
    consent.specialty!==current.specialty||consent.revision!==current.revision||consent.total!==current.total)
    throw new Error('consult_price_confirmation_required');
  return current;
}
