// UI-only validation for the fleet/garage QA batch.
type VehicleFields={vin:string,engine:string,configurationNotes:string};
export function vehicleDraft(v:{vin?:unknown,engine?:unknown,configuration_notes?:unknown}):VehicleFields{
 return {vin:String(v.vin??''),engine:String(v.engine??''),configurationNotes:String(v.configuration_notes??'')};
}
export function vehicleDelta(base:VehicleFields,draft:VehicleFields):Partial<Record<keyof VehicleFields,string|null>>{
 const fields=['vin','engine','configurationNotes'] as const;
 return Object.fromEntries(fields.filter(k=>draft[k].trim()!==base[k].trim()).map(k=>[k,draft[k].trim()||null]));
}
export function vehicleConflicts(base:VehicleFields,current:VehicleFields,delta:Partial<Record<keyof VehicleFields,string|null>>){
 return (Object.keys(delta) as (keyof VehicleFields)[]).filter(k=>current[k].trim()!==base[k].trim()&&current[k].trim()!==(delta[k]??''));
}
export function sameFleetSettings(a:any,b:any):boolean{
 if(!a||!b)return false;
 return a.mode===b.mode&&(a.perOrder??null)===(b.perOrder??null)&&(a.perMonth??null)===(b.perMonth??null)&&
  [...new Set([...Object.keys(a.allow??{}),...Object.keys(b.allow??{})])].every(k=>a.allow?.[k]===b.allow?.[k]);
}
export function fleetLimitTexts(s:any){return {perOrder:s.perOrder==null?'':String(s.perOrder/100),perMonth:s.perMonth==null?'':String(s.perMonth/100)};}
export function fleetSettingsDirty(draft:any,baseline:any,limits:{perOrder:string,perMonth:string}){
 if(!draft||!baseline)return false;
 const old=fleetLimitTexts(baseline);
 return !sameFleetSettings(draft,baseline)||limits.perOrder!==old.perOrder||limits.perMonth!==old.perMonth;
}
export function checkedOrderPricing(p:any):any{
 if(!p||typeof p!=='object'||!['eco','comfort','pro'].every(k=>Number.isSafeInteger(p.tiers?.[k]?.callOut)&&p.tiers[k].callOut>=0)
   ||(p.zones!=null&&(!Array.isArray(p.zones)||p.zones.some((z:any)=>!z||typeof z.id!=='string'||typeof z.name!=='string'||typeof z.km!=='number'))))
  throw Error('Тариф получен не полностью. Повторите проверку тарифа перед отправкой заявки.');
 return p;
}
