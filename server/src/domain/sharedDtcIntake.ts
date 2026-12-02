import { createHash } from 'node:crypto';
import type { Db } from '../db/index.ts';

const digest = (s:string) => createHash('sha256').update(s,'utf8').digest('hex');
const protocols = new Set(['J1939','J1587','UDS','KWP2000','OBD','OBD2','ISO11992','OEM','BLINK','WWH-OBD']);
export interface IntakeRow {
  protocol:string; make:string; ecu:string; variant:string; code:string;
  description:string; source:string; locator:string; evidence:'candidate'|'verified';
}
export interface IntakePackage { schema:1; origin:string; records:IntakeRow[] }
const identity = (r:IntakeRow) => JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code]);
const rowId = (r:IntakeRow) => digest(JSON.stringify(r));
function field(r:Record<string,unknown>, key:string, limit:number):string {
  const v=r[key];
  if(typeof v!=='string' || !v.trim() || v.length>limit || /[\u0000-\u001f\u007f]/.test(v)) throw new Error('Invalid '+key);
  return v.trim();
}
function object(v:unknown):Record<string,unknown> {
  if(!v || typeof v!=='object' || Array.isArray(v)) throw new Error('Expected object');
  return v as Record<string,unknown>;
}
function codeFor(p:string,code:string):string {
  if(p==='J1939') {
    const m=/^(\d{1,6}):(\d{1,2})$/.exec(code);
    if(!m || Number(m[1])>524287 || Number(m[2])>31) throw new Error('Invalid SPN:FMI');
    return Number(m[1])+':'+Number(m[2]);
  }
  if((p==='OBD'||p==='OBD2'||p==='WWH-OBD') && !/^[PCBU][0-3][0-9A-F]{3}$/.test(code)) throw new Error('Invalid OBD code');
  if(p==='UDS' && !/^[0-9A-F]{6}$/.test(code)) throw new Error('Invalid UDS code');
  if(p==='J1587'){
    const m=/^MID(\d{1,3}) (PID|SID|PPID|PSID)(\d{1,3}) FMI(\d{1,2})$/.exec(code);
    if(!m||Number(m[1])>255||Number(m[3])>511||Number(m[4])>15) throw new Error('Invalid J1587 code');
    return 'MID'+Number(m[1])+' '+m[2]+Number(m[3])+' FMI'+Number(m[4]);
  }
  return code;
}
export function parseIntake(raw:string):IntakePackage {
  if(Buffer.byteLength(raw,'utf8')>50_000_000) throw new Error('Package too large');
  const input=object(JSON.parse(raw));
  if(input.schema!==1 || !Array.isArray(input.records) || input.records.length<1 || input.records.length>100_000) throw new Error('Invalid package schema or size');
  const origin=field(input,'origin',120);
  const records=input.records.map((value:unknown):IntakeRow=>{
    const r=object(value);
    const protocol=field(r,'protocol',40).toUpperCase();
    if(!protocols.has(protocol)) throw new Error('Unknown protocol');
    const source=field(r,'source',2000);
    const u=new URL(source);
    if(u.protocol!=='https:' || u.username || u.password) throw new Error('HTTPS evidence URL required');
    const evidence=field(r,'evidence',20);
    if(evidence!=='candidate' && evidence!=='verified') throw new Error('Invalid evidence flag');
    return {protocol,make:field(r,'make',120).toUpperCase(),ecu:field(r,'ecu',120).toUpperCase(),
      variant:field(r,'variant',180).toUpperCase(),code:codeFor(protocol,field(r,'code',120).toUpperCase()),
      description:field(r,'description',3000),source,locator:field(r,'locator',500),evidence};
  });
  return {schema:1,origin,records};
}
export function inspectIntake(raw:string) {
  const p=parseIntake(raw);
  const unique=new Map<string,IntakeRow>();
  const byKey=new Map<string,Set<string>>();
  for(const r of p.records){
    unique.set(rowId(r),r);
    const key=identity(r);
    const descriptions=byKey.get(key)??new Set<string>();
    descriptions.add(r.description);
    byKey.set(key,descriptions);
  }
  return {origin:p.origin,batchSha256:digest(raw),received:p.records.length,unique:[...unique.entries()],
    duplicateRows:p.records.length-unique.size,uniqueIdentities:byKey.size,
    conflictingIdentities:[...byKey].filter(([,v])=>v.size>1).map(([k])=>k).sort()};
}
export async function stageIntake(db:Db, raw:string) {
  const report=inspectIntake(raw);
  if(report.origin.toUpperCase()==='SITRAK_DEFERRED_SCOPED_V1'||report.unique.some(([,r])=>r.variant.startsWith('SCOPE-SHA256:')))throw Error('Scoped deferred candidates require signed staging handoff');
  return db.tx(async q=>{
    let inserted=0;
    for(let i=0;i<report.unique.length;i+=100){
      const params:unknown[]=[];
      const values:string[]=[];
      for(const [id,r] of report.unique.slice(i,i+100)){
        const start=params.length;
        params.push(id,r.protocol,r.make,r.ecu,r.variant,r.code,r.description,r.source,r.locator,r.evidence,report.origin,report.batchSha256);
        values.push('('+Array.from({length:12},(_,k)=>'$'+(start+k+1)).join(',')+')');
      }
      const result=await q.query<{id:string}>(`insert into diagnostic_code_candidates
        (id,protocol,make,ecu,variant,code,description,source_url,source_locator,input_evidence,origin,first_batch_sha256)
        values ${values.join(',')} on conflict (id) do nothing returning id`,params);
      inserted+=result.length;
    }
    // Compare against earlier intakes as well. Existing canonical rows are NEVER mutated.
    const conflicts=await q.query<{protocol:string;make:string;ecu:string;variant:string;code:string}>(`
      select protocol,make,ecu,variant,code from diagnostic_code_candidates
      where review_state<>'rejected' group by protocol,make,ecu,variant,code
      having count(distinct description)>1
      order by protocol,make,ecu,variant,code`);
    return {origin:report.origin,batchSha256:report.batchSha256,received:report.received,
      uniqueIdentities:report.uniqueIdentities,duplicateRows:report.duplicateRows,
      inserted,alreadyPresent:report.unique.length-inserted,
      conflictingIdentities:report.conflictingIdentities,stagingConflicts:conflicts};
  });
}
