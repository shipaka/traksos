// Keep this projection aligned with server sharedSummary. It is an estimate
// for the already loaded private report, not a substitute for server validation.
export const MINI_SHARE_MAX_BYTES=100000;
export type MiniSharePayload={
 observedAt:number,vehicle:string,maker:string,model:string,blockLabel:string,
 part:string,format:string,outcome:string,kind:string,details:string[],diagnosticEvidence?:unknown
};
type JsonRecord=Record<string,unknown>;
const record=(v:unknown):v is JsonRecord=>!!v&&typeof v==='object'&&!Array.isArray(v);
const integer=(v:unknown):v is number=>typeof v==='number'&&Number.isInteger(v);
export function miniJsonBytes(value:unknown){return new TextEncoder().encode(JSON.stringify(value)).length;}
function faultKey(v:unknown):string|null{
 if(!record(v))return null;
 if(v.format==='J1939'&&integer(v.spn)&&integer(v.fmi))return 'J1939:'+v.spn+':'+v.fmi;
 if(v.format==='UDS'&&typeof v.hex==='string'&&/^[0-9A-F]{6}$/.test(v.hex))return 'UDS:'+v.hex;
 if(v.format==='J1587'&&integer(v.mid)&&(v.type==='PID'||v.type==='SID')&&integer(v.identifier)&&integer(v.fmi))return 'J1587:'+v.mid+':'+v.type+':'+v.identifier+':'+v.fmi;
 return null;
}
export function miniShareSize(p:MiniSharePayload,indices:readonly number[],includeFaults:boolean):number|null{
 if(indices.some(i=>!integer(i)||i<0||typeof p.details[i]!=='string'))return null;
 const summary={observedAt:p.observedAt,vehicle:p.vehicle,maker:p.maker,model:p.model,blockLabel:p.blockLabel,
   part:p.part,format:p.format,outcome:p.outcome,kind:p.kind,details:[...indices].sort((a,b)=>a-b).map(i=>p.details[i])};
 if(!includeFaults)return miniJsonBytes(summary);
 const e=p.diagnosticEvidence;
 if(!record(e)||e.source!=='MANUAL_IMPORT'||!Array.isArray(e.events)||e.events.length!==1)return null;
 const event=e.events[0];
 if(!record(event)||event.kind!=='READ'||!Array.isArray(event.faults))return null;
 const faults:{code:string,status:string,ecuOccurrence:number|null}[]=[];
 for(const f of event.faults){
   if(!record(f)||typeof f.status!=='string'||!['ACTIVE','STORED','UNKNOWN'].includes(f.status))return null;
   const code=faultKey(f.code);
   if(code===null||(f.ecuOccurrence!==undefined&&!integer(f.ecuOccurrence)))return null;
   faults.push({code,status:f.status,ecuOccurrence:integer(f.ecuOccurrence)?f.ecuOccurrence:null});
 }
 return miniJsonBytes({...summary,faults,source:'MANUAL_IMPORT'});
}
