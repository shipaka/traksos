export const insuranceFieldLimits:Record<string,number>={brand:90,model:90,year:4,plate:24,vin:17,category:60,bodyType:90,chassisNumber:50,engineNumber:80,enginePower:60,maximumMass:40,emptyMass:40,registrationCertificate:80,registrationRegion:90,trailerPlate:30,usage:120};
export function insuranceVehicleError(v:Record<string,string>):{key:string;message:string}|null{
  for(const [key,min] of [['brand',1],['model',1],['plate',3]] as const){
    const value=(v[key]??'').trim();
    if(value.length<min||value.length>insuranceFieldLimits[key])return {key,message:'Допустимая длина: '+min+'–'+insuranceFieldLimits[key]+' знаков.'};
  }
  if(!/^\d{4}$/.test(v.year)||Number(v.year)<1960||Number(v.year)>2100)return {key:'year',message:'Год выпуска: от 1960 до 2100.'};
  const vin=(v.vin??'').trim().toUpperCase().replace(/\s+/g,'');
  if(!/^[A-Z0-9-]{11,17}$/.test(vin)||!/[A-Z0-9]/.test(vin)||v.vin.trim().length>17)return {key:'vin',message:'VIN / номер рамы: 11–17 латинских букв, цифр или дефисов.'};
  for(const [key,max] of Object.entries(insuranceFieldLimits))if((v[key]??'').trim().length>max)return {key,message:'Не более '+max+' знаков.'};
  return null;
}
export type InsuranceSubmitted={vehicleId:string;agentId:string;applicant:Record<string,string>;vehicle:Record<string,string>;comment:string;requester:string;startedAt:number};
export function findInsuranceReadback(rows:unknown,s:InsuranceSubmitted):string|null{
  if(!Array.isArray(rows))throw Error('response');
  const same=(actual:unknown,expected:Record<string,string>)=>!!actual&&typeof actual==='object'&&Object.entries(expected).every(([k,v])=>String((actual as Record<string,unknown>)[k]??'').trim()===v.trim());
  const matches=rows.filter(r=>r&&typeof r.id==='string'&&r.kind==='insurance'&&r.requested_by===s.requester&&r.assigned_to===s.agentId&&
    (!s.vehicleId||r.vehicle_id===s.vehicleId)&&Number.isFinite(Date.parse(r.created_at))&&Date.parse(r.created_at)>=s.startedAt-120000&&
    String(r.comment??'')===s.comment&&same(r.insurance_details?.applicant,s.applicant)&&same(r.insurance_details?.vehicle,s.vehicle));
  return matches.length===1?matches[0].id:null;
}
export const availableInsuranceChoice=(choice:string,proposals:readonly {id:string}[])=>proposals.some(p=>p.id===choice)?choice:'';
