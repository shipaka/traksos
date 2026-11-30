import {VEHICLE_FIELDS,type VehicleKey} from '../insuranceVehicleFields.ts';

export type CommonInsurance={agentId:string;firstName:string;lastName:string;middleName:string};
export type TruckFields=Record<VehicleKey,string>;
export type ItemPayload=Readonly<{comment:string;insurance:Readonly<{
  agentId:string;consentToPartner:true;details:Readonly<{applicant:Readonly<{
    firstName:string;lastName:string;middleName:string;
  }>;vehicle:Readonly<TruckFields>}>;
}>}>;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const limits:Record<VehicleKey,number>={brand:90,model:90,year:4,plate:24,vin:17,category:60,bodyType:90,
  chassisNumber:50,engineNumber:80,enginePower:60,maximumMass:40,emptyMass:40,registrationCertificate:80,
  registrationRegion:90,trailerPlate:30,usage:120};
export const insuranceFieldLimit=(key:VehicleKey)=>limits[key];
export function prepareGroupItem(common:CommonInsurance,truck:TruckFields,comment:string,consent:boolean,agentIds:readonly string[]):ItemPayload|null{
  if(consent!==true||!uuid(common.agentId)||!agentIds.includes(common.agentId)||typeof comment!=='string'||comment.length>2000)return null;
  const applicant={firstName:common.firstName.trim(),lastName:common.lastName.trim(),middleName:common.middleName.trim()};
  if(!applicant.firstName||!applicant.lastName||Object.values(applicant).some(v=>v.length>90))return null;
  const vehicle={} as TruckFields;
  for(const [key] of VEHICLE_FIELDS){
    if(typeof truck[key]!=='string')return null;
    const value=truck[key].trim();
    if(value.length>limits[key])return null;
    vehicle[key]=value;
  }
  if(!vehicle.brand||!vehicle.model||!/^\d{4}$/.test(vehicle.year)||vehicle.plate.length<3||vehicle.vin.length<11)return null;
  return Object.freeze({comment,insurance:Object.freeze({agentId:common.agentId,consentToPartner:true as const,
    details:Object.freeze({applicant:Object.freeze(applicant),vehicle:Object.freeze(vehicle)})})});
}
export type ItemReply={requestId:string;replayed:boolean;notification:'dispatched'|'unknown'|'not_repeated'};
export function decodeGroupItemReply(value:unknown):ItemReply|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const v=value as Record<string,unknown>;
  if(!uuid(v.requestId)||typeof v.replayed!=='boolean')return null;
  if(v.replayed?v.notification!=='not_repeated':v.notification!=='dispatched'&&v.notification!=='unknown')return null;
  return {requestId:v.requestId,replayed:v.replayed,notification:v.notification as ItemReply['notification']};
}
