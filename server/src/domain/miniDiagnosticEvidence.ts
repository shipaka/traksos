import {z} from 'zod';

// Observations reported by a client are evidence, not proof of repair or live ECU access.
// Never associate vehicles by part number, protocol address, adapter serial or model alone.
const text=z.string().trim().min(1).max(120).refine(v=>!/[\u0000-\u001f\u007f]/.test(v));
const time=z.number().int().min(0).max(4102444800000);
const code=z.discriminatedUnion('format',[
 z.object({format:z.literal('J1939'),spn:z.number().int().min(0).max(524287),fmi:z.number().int().min(0).max(31)}).strict(),
 z.object({format:z.literal('UDS'),hex:z.string().regex(/^[0-9A-F]{6}$/)}).strict(),
 z.object({format:z.literal('J1587'),mid:z.number().int().min(0).max(255),type:z.enum(['PID','SID']),identifier:z.number().int().min(0).max(511),fmi:z.number().int().min(0).max(15)}).strict()
]);
const fault=z.object({
 code,status:z.enum(['ACTIVE','STORED','UNKNOWN']),ecuOccurrence:z.number().int().min(0).max(126).optional(),
 ecuFirstAt:time.optional(),ecuLastAt:time.optional(),ecuTimeEvidence:text.optional()
}).strict().superRefine((v,c)=>{
 if((v.ecuFirstAt!==undefined||v.ecuLastAt!==undefined)&&!v.ecuTimeEvidence)
  c.addIssue({code:'custom',message:'ECU timestamp provenance required'});
 if(v.ecuFirstAt!==undefined&&v.ecuLastAt!==undefined&&v.ecuFirstAt>v.ecuLastAt)
  c.addIssue({code:'custom',message:'Inconsistent ECU times'});
});
const read=z.object({
 kind:z.literal('READ'),at:time,result:z.enum(['COMPLETE','PARTIAL','NO_RESPONSE','REJECTED','CANCELLED']),
 faults:z.array(fault).max(256),scope:z.enum(['ACTIVE','STORED','BOTH','UNKNOWN'])
}).strict().superRefine((v,c)=>{
 if(['NO_RESPONSE','REJECTED','CANCELLED'].includes(v.result)&&v.faults.length)
  c.addIssue({code:'custom',message:'No fault rows on failed read'});
 if(v.result==='COMPLETE'&&v.scope==='UNKNOWN')c.addIssue({code:'custom',message:'Complete read needs scope'});
 if(v.scope==='ACTIVE'&&v.faults.some(f=>f.status!=='ACTIVE')||v.scope==='STORED'&&v.faults.some(f=>f.status!=='STORED'))
  c.addIssue({code:'custom',message:'Fault status outside read scope'});
});
const clear=z.object({
 kind:z.literal('CLEAR'),at:time,beforeReportId:z.string().uuid(),afterReportId:z.string().uuid().optional(),
 result:z.enum(['REQUESTED','ACKNOWLEDGED','REJECTED','NO_RESPONSE','UNKNOWN','CANCELLED'])
}).strict();
// Clear is an independent event; even ACK never means repaired. Post-read is a separate report.
export const miniDiagnosticEvidence=z.object({
 version:z.literal(1),source:z.enum(['MANUAL_IMPORT','DEVICE_REPORTED','DEMO']),
 adapter:z.object({model:text,firmware:text.optional(),hardware:text.optional(),installationId:z.string().uuid().optional()}).strict(),
 ecu:z.object({system:text,manufacturer:text.optional(),part:text.optional(),hardware:text.optional(),software:text.optional(),
 serial:text.optional(),bus:text.optional(),address:text.optional(),protocol:z.enum(['J1939','UDS','J1587','KWP','UNKNOWN'])}).strict(),
 events:z.array(z.union([read,clear])).min(1).max(32)
}).strict().superRefine((v,c)=>{
 for(let i=1;i<v.events.length;i++)if(v.events[i].at<v.events[i-1].at)c.addIssue({code:'custom',message:'Events out of order'});
});
export type MiniDiagnosticEvidence=z.infer<typeof miniDiagnosticEvidence>;
export type MiniDiagnosticRead=Extract<MiniDiagnosticEvidence['events'][number],{kind:'READ'}>;
export function faultCodeKey(c:z.infer<typeof code>):string{
 switch(c.format){
  case 'J1939':return 'J1939:'+c.spn+':'+c.fmi;
  case 'UDS':return 'UDS:'+c.hex;
  case 'J1587':return 'J1587:'+c.mid+':'+c.type+':'+c.identifier+':'+c.fmi;
 }
}
// Caller supplies only already-authorized reports for one vehicle AND verified ECU instance.
// An address or part alone is not a verified instance. Do not mix demo or source types.
// Observation count is distinct reports, not a count of physical failures.
export function summarizeMiniDiagnosticReads(rows:ReadonlyArray<{id:string,evidence:MiniDiagnosticEvidence}>,source:'MANUAL_IMPORT'|'DEVICE_REPORTED'){
 const seen=new Set<string>();
 const result=new Map<string,{code:string,firstObservedAt:number,lastObservedAt:number,readCount:number,lastStatus:string,ecuOccurrence:number|null}>();
 const ordered=rows.flatMap(row=>row.evidence.source===source?row.evidence.events.filter((e):e is MiniDiagnosticRead=>e.kind==='READ').map(e=>({id:row.id,e})):[])
  .sort((a,b)=>a.e.at-b.e.at||a.id.localeCompare(b.id));
 for(const {id,e} of ordered)for(const f of e.faults){
  const key=faultCodeKey(f.code);const marker=id+'|'+key;const previous=result.get(key);
  const fresh=!seen.has(marker);seen.add(marker);
  result.set(key,{code:key,firstObservedAt:previous?.firstObservedAt??e.at,lastObservedAt:e.at,
   readCount:(previous?.readCount??0)+(fresh?1:0),lastStatus:f.status,ecuOccurrence:f.ecuOccurrence??null});
 }
 return [...result.values()].sort((a,b)=>b.lastObservedAt-a.lastObservedAt||a.code.localeCompare(b.code));
}
// Existing private import API may carry structured read evidence only; not live claims or clear.
export function validOfflineEvidence(v:MiniDiagnosticEvidence,observedAt:number,format:string):boolean{
 if(v.source!=='MANUAL_IMPORT'||v.events.length!==1||v.events.some(e=>e.kind!=='READ'||e.at!==observedAt))return false;
 const expected=format==='J1939_DM1'||format==='J1939_DM2'?'J1939':format==='UDS'?'UDS':format==='J1587'?'J1587':null;
 if(!expected||v.ecu.protocol!==expected)return false;
 return v.events.every(e=>e.kind==='READ'&&['COMPLETE','PARTIAL'].includes(e.result)&&e.faults.every(f=>f.code.format===expected && f.ecuFirstAt===undefined && f.ecuLastAt===undefined)&&
  (format!=='J1939_DM1'||e.scope==='ACTIVE')&&(format!=='J1939_DM2'||e.scope==='STORED'));
}

// This view is restricted by the caller to one authorized asset/order and the
// viewer's own reports. Grouping by *declared* context is only a comparison
// aid, not proof of an installed ECU's identity (especially missing bus/serial).
export const MINI_HISTORY_WINDOW=100;
export type MiniHistoryRow={id:string,observed_at:Date|string,route:string,evidence:unknown};
export function buildMiniHistoryWindow(rows:ReadonlyArray<MiniHistoryRow>){
 const window=rows.slice(0,MINI_HISTORY_WINDOW);
 const groups=new Map<string,{context:{route:string,system:string,protocol:string,address:string|null,bus:string|null,part:string|null},rows:{id:string,evidence:MiniDiagnosticEvidence}[]}>();
 let skipped=0;
 for(const row of window){
  const decoded=miniDiagnosticEvidence.safeParse(row.evidence);
  if(!decoded.success||decoded.data.source!=='MANUAL_IMPORT'){skipped++;continue;}
  const e=decoded.data;
  const context={route:row.route,system:e.ecu.system,protocol:e.ecu.protocol,address:e.ecu.address??null,bus:e.ecu.bus??null,part:e.ecu.part??null};
  // Separate changed hardware/software/serial. Do not send serial in the summary.
  const key=JSON.stringify([context,e.ecu.manufacturer??null,e.ecu.hardware??null,e.ecu.software??null,e.ecu.serial??null]);
  const group=groups.get(key)??{context,rows:[] as {id:string,evidence:MiniDiagnosticEvidence}[]};
  group.rows.push({id:row.id,evidence:e});groups.set(key,group);
 }
 return {
  source:'MANUAL_IMPORT' as const,identity:'DECLARED_CONTEXT_ONLY' as const,
  scannedReports:window.length,skippedReports:skipped,windowLimit:MINI_HISTORY_WINDOW,truncated:rows.length>MINI_HISTORY_WINDOW,
  newestObservedAt:window[0]?new Date(window[0].observed_at).toISOString():null,
  oldestObservedAt:window.at(-1)?new Date(window.at(-1)!.observed_at).toISOString():null,
  groupCount:groups.size,
  groups:[...groups.values()].slice(0,20).map(g=>{
   const codes=summarizeMiniDiagnosticReads(g.rows,'MANUAL_IMPORT');
   return {context:g.context,reportCount:g.rows.length,codeCount:codes.length,codes:codes.slice(0,50)};
  })
 };
}

// Pure identity decision only. Server-side association and a trusted,
// profile-validated unique identifier are prerequisites; no global VIN lookup.
export type MiniIdentityDecision='UNASSIGNED'|'VEHICLE_ONLY'|'ECU_CANDIDATE'|'IDENTITY_CONFLICT';
export function miniIdentityDecision(input:{assetAuthorized:boolean,assetConfirmed:boolean,source:MiniDiagnosticEvidence['source'],profileValidated:boolean,identifierKind:'SERIAL'|'OEM_UNIQUE'|'PART'|'ADDRESS'|'NONE',identifier:string|null,conflict:boolean}):MiniIdentityDecision{
 if(!input.assetAuthorized||!input.assetConfirmed)return 'UNASSIGNED';
 if(input.conflict)return 'IDENTITY_CONFLICT';
 if(input.source!=='DEVICE_REPORTED'||!input.profileValidated||!['SERIAL','OEM_UNIQUE'].includes(input.identifierKind))return 'VEHICLE_ONLY';
 const id=input.identifier?.trim();
 if(!id||id.length>120||/^(?:0+|f+|unknown|n\/a|неизвестно)$/i.test(id))return 'VEHICLE_ONLY';
 // Candidate requires confirmation of installation and collision checks.
 return 'ECU_CANDIDATE';
}
