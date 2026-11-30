import type {GarageVehicle} from './insuranceGroupWorkflowScope.ts';
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function insuranceGroupClientOwner(me:unknown,mode:unknown):string|null{
  if(mode!=='client'||!obj(me)||!uuid(me.id)||me.owner_id!==null||!Array.isArray(me.roles)||
    !me.roles.includes('client')||me.roles.includes('driver'))return null;
  return me.id;
}
export function insuranceGroupClientData(ownerId:string,me:unknown,vehicles:unknown,agents:unknown){
  if(insuranceGroupClientOwner(me,'client')!==ownerId||!obj(me)||me.status!=='active'||
    !Array.isArray(vehicles)||!Array.isArray(agents))return null;
  const garage:GarageVehicle[]=[],partners:{id:string;name:string}[]=[];
  const seen=new Set<string>(),agentIds=new Set<string>();
  for(const v of vehicles){
    if(!obj(v)||!uuid(v.id)||v.owner_id!==ownerId||seen.has(v.id)||typeof v.brand!=='string'||!v.brand.trim())return null;
    seen.add(v.id);
    const fields:Record<string,unknown>={};
    for(const k of ['brand','model','year','plate','vin','vin_code','trailer_plate']){
      const value=v[k];
      if(value!==undefined&&value!==null&&typeof value!=='string'&&typeof value!=='number')return null;
      if(value!==undefined)fields[k]=value;
    }
    const label=[fields.brand,fields.model,fields.year,fields.plate].filter(Boolean).join(' · ');
    garage.push({id:v.id,label,fields});
  }
  for(const a of agents){
    if(!obj(a)||!uuid(a.id)||agentIds.has(a.id)||typeof a.name!=='string'||!a.name.trim())return null;
    agentIds.add(a.id);partners.push({id:a.id,name:a.name});
  }
  return {garage,agents:partners};
}
