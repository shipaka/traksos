import type { PublishedDtc,DtcSearchScope } from './sharedDtcCatalog.ts';
export interface DtcGroup {
  id:string;system:string|null;make:string;ecu:string;variant:string|null;protocol:string;count:number;
}
type Bucket={group:DtcGroup;records:PublishedDtc[]};
// The canonical key may be a JSON pair for new candidate imports. Legacy keys
// remain opaque; never split free text on dashes or infer an ECU variant.
export function displayEcu(key:string):{ecu:string;variant:string|null}{
  if(key.startsWith('[')){
    try{
      const p:unknown=JSON.parse(key);
      if(Array.isArray(p)&&p.length===2&&p.every(x=>typeof x==='string'&&x.trim()))
        return {ecu:p[0],variant:p[1]};
    }catch{/* opaque legacy key */}
  }
  return {ecu:key,variant:null};
}
const same=(a:string,b:string)=>a.toLowerCase()===b.toLowerCase();
export function groupDtc(records:readonly PublishedDtc[],vehicle?:DtcSearchScope['vehicle']):Bucket[]{
  const groups=new Map<string,Bucket>();
  const seen=new Set<string>();
  for(const record of records){
    // Defensive deduplication: one stable DTC id counts only once per bucket.
    if(seen.has(record.id))continue;
    seen.add(record.id);
    const associations=record.applicability.filter(a=>a.evidence_url.trim()&&
      (!vehicle||(a.vehicle_kind===vehicle.kind&&same(a.vehicle_make,vehicle.make)&&same(a.vehicle_model,vehicle.model))));
    if(vehicle&&associations.length===0)continue;
    const systems=new Set<string|null>(associations.map(a=>a.system_name.trim()||null));
    if(!systems.size)systems.add(null);
    const {ecu,variant}=displayEcu(record.ecu);
    for(const system of systems){
      // Use original ECU key, not display label, for identity.
      const id=JSON.stringify([system,record.make,record.ecu,record.protocol]);
      let bucket=groups.get(id);
      if(!bucket){bucket={group:{id,system,make:record.make,ecu,variant,protocol:record.protocol,count:0},records:[]};groups.set(id,bucket);}
      bucket.records.push(record);
      bucket.group.count++;
    }
  }
  return [...groups.values()].sort((a,b)=>a.group.id<b.group.id?-1:a.group.id>b.group.id?1:0);
}
