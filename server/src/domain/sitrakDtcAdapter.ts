import { createHash } from 'node:crypto';
import { inspectIntake,type IntakeRow,type IntakePackage } from './sharedDtcIntake.ts';
export const SITRAK_SOURCE="https://github.com/STAS63-bit/sitrak-error-codes/blob/master/error-codes.json";
export const SITRAK_CREDIT='МегаДата / megadata.pro — https://megadata.pro — CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)';
const hash=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
function scalar(v:unknown):string{
  return typeof v==='string'?v.trim():typeof v==='number'&&Number.isSafeInteger(v)?String(v):'';
}
function clean(v:unknown):string{
  return typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]+/g,' ').replace(/\s+/g,' ').trim():'';
}
function pair(spn:string,fmi:string):string|null{
  if(!/^\d{1,6}$/.test(spn)||!/^\d{1,2}$/.test(fmi))return null;
  if(Number(spn)>524287||Number(fmi)>31)return null;
  return Number(spn)+':'+Number(fmi);
}
function vendorCode(s:string):string|null{
  const c=s.toUpperCase();
  // Preserve leading zeros. Unknown placeholders are not valid codes.
  return c.length<=120&&/^[A-Z0-9][A-Z0-9 .:_/-]*$/.test(c)&&/\d/.test(c)&&!['N/A','NA','NULL','UNKNOWN'].includes(c)?c:null;
}
export function convertSitrak(raw:string){
  if(Buffer.byteLength(raw,'utf8')>50_000_000)throw Error('Upstream file too large');
  const input:unknown=JSON.parse(raw);
  if(!Array.isArray(input)||!input.length||input.length>50_000)throw Error('Unexpected SITRAK dataset shape');
  const records:IntakeRow[]=[];
  const systems=new Map<string,number>();
  const reasons:Record<string,number>={invalidRow:0,noSystem:0,noDescription:0,descriptionTooLong:0,noCode:0};
  let convertedRows=0,spnPairs=0,oemAliases=0,bilingualRows=0;
  for(const entry of input){
    if(!entry||typeof entry!=='object'||Array.isArray(entry)){reasons.invalidRow++;continue;}
    const r=entry as Record<string,unknown>;
    const system=clean(r.system);
    if(!system||system.length>120){reasons.noSystem++;continue;}
    const ru=clean(r.description_ru),en=clean(r.description_en);
    if(!ru&&!en){reasons.noDescription++;continue;}
    const description=[ru?'RU: '+ru:'',en?'EN: '+en:''].filter(Boolean).join(' | ');
    if(description.length>3000){reasons.descriptionTooLong++;continue;}
    const spn=scalar(r.spn),fmi=scalar(r.fmi),dtc=scalar(r.dtc);
    const j1939=pair(spn,fmi),oem=vendorCode(dtc);
    if(!j1939&&!oem){reasons.noCode++;continue;}
    const fingerprint=hash(JSON.stringify([system,spn,fmi,dtc,ru,en]));
    // Source is scoped to the vehicle brand, not a universal supplier ECU.
    // Unknown firmware/variant stays explicit, and is never a vehicle match.
    const common={make:'SITRAK',ecu:system,variant:'UNSPECIFIED',description,source:SITRAK_SOURCE,
      locator:'source-row SHA256 '+fingerprint+'; '+SITRAK_CREDIT,evidence:'candidate' as const};
    if(j1939){records.push({...common,protocol:'J1939',code:j1939});spnPairs++;}
    // An upstream DTC string is an OEM alias, not proof of OBD2/UDS protocol.
    if(oem){records.push({...common,protocol:'OEM',code:oem});oemAliases++;}
    convertedRows++;
    if(ru&&en)bilingualRows++;
    systems.set(system,(systems.get(system)??0)+1);
  }
  if(!records.length)throw Error('No usable records in upstream dataset');
  const pack:IntakePackage={schema:1,origin:'SITRAK / МегаДата CC BY 4.0',records};
  const json=JSON.stringify(pack);
  const intake=inspectIntake(json);
  return {json,report:{source:SITRAK_SOURCE,credit:SITRAK_CREDIT,sourceSha256:hash(raw),
    inputRows:input.length,convertedRows,skippedRows:input.length-convertedRows,reasons,
    systems:Object.fromEntries([...systems].sort(([a],[b])=>a<b?-1:a>b?1:0)),
    bilingualRows,spnPairs,oemAliases,candidateRows:records.length,
    uniqueCandidateRows:intake.unique.length,uniqueIdentities:intake.uniqueIdentities,
    duplicateRows:intake.duplicateRows,conflictingIdentities:intake.conflictingIdentities,
    packageSha256:intake.batchSha256}};
}
