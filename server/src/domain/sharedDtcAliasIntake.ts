import { createHash } from 'node:crypto';
import type { Db } from '../db/index.ts';
import { inspectIntake,type IntakeRow } from './sharedDtcIntake.ts';
const hash=(s:string)=>createHash('sha256').update(s,'utf8').digest('hex');
type Key=Pick<IntakeRow,'protocol'|'make'|'ecu'|'variant'|'code'>;
const key=(r:Key)=>JSON.stringify([r.protocol,r.make,r.ecu,r.variant,r.code].map(x=>x.trim().toUpperCase()));
function obj(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Expected object');
  return v as Record<string,unknown>;
}
function field(v:unknown,max:number):string{
  if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/.test(v))throw Error('Invalid alias field');
  return v.trim();
}
export function inspectAliasIntake(raw:string){
  const intake=inspectIntake(raw);
  const input=obj(JSON.parse(raw));
  if(!Array.isArray(input.aliases)||input.aliases.length<1||input.aliases.length>100000)throw Error('Invalid aliases list');
  const targets=new Map<string,string[]>();
  for(const [id,r] of intake.unique){
    const k=key(r);targets.set(k,[...(targets.get(k)??[]),id]);
  }
  const aliases=new Map<string,{candidateId:string;protocol:string;code:string;source:string;locator:string}>();
  const possibleConflicts=new Map<string,Set<string>>();
  for(const value of input.aliases){
    const a=obj(value),t=obj(a.target);
    const target={protocol:field(t.protocol,40),make:field(t.make,120),ecu:field(t.ecu,120),variant:field(t.variant,180),code:field(t.code,120)};
    const targetKey=key(target),ids=targets.get(targetKey);
    if(!ids||ids.length!==1)throw Error('Alias target missing or ambiguous');
    const protocol=field(a.protocol,40).toUpperCase(),code=field(a.code,120).toUpperCase();
    // Only explicit OEM alternative identifiers in this first intake.
    if(protocol!=='OEM'||!/^[A-Z0-9][A-Z0-9 .:_/-]*$/.test(code)||!/[0-9]/.test(code))throw Error('Invalid OEM alias');
    if(protocol===target.protocol.toUpperCase()&&code===target.code.toUpperCase())throw Error('Alias equals primary identifier');
    const source=field(a.source,2000),url=new URL(source);
    if(url.protocol!=='https:'||url.username||url.password)throw Error('HTTPS evidence required');
    const locator=field(a.locator,500);
    const row={candidateId:ids[0],protocol,code,source,locator};
    aliases.set(hash(JSON.stringify(row)),row);
    const context=JSON.stringify([target.make.toUpperCase(),target.ecu.toUpperCase(),target.variant.toUpperCase(),protocol,code]);
    const links=possibleConflicts.get(context)??new Set<string>();links.add(targetKey);possibleConflicts.set(context,links);
  }
  return {sourceRows:intake.received,uniquePrimaryKeys:intake.uniqueIdentities,aliases:[...aliases.entries()],
    aliasConflicts:[...possibleConflicts].filter(([,v])=>v.size>1).map(([k])=>k),
    batchSha256:intake.batchSha256};
}
export async function stageAliasIntake(db:Db,raw:string){
  const report=inspectAliasIntake(raw);
  return db.tx(async q=>{
    let inserted=0;
    for(const [id,a] of report.aliases){
      // Candidate descriptions must already have been staged using importSharedDtc.
      const candidate=await q.one('select id from diagnostic_code_candidates where id=$1',[a.candidateId]);
      if(!candidate)throw Error('Stage the primary candidates first');
      const rows=await q.query('insert into diagnostic_code_alias_candidates(id,candidate_id,protocol,code,source_url,source_locator) values ($1,$2,$3,$4,$5,$6) on conflict (id) do nothing returning id',[id,a.candidateId,a.protocol,a.code,a.source,a.locator]);
      inserted+=rows.length;
    }
    return {inserted,alreadyPresent:report.aliases.length-inserted,primaryKeys:report.uniquePrimaryKeys,aliasConflicts:report.aliasConflicts};
  });
}
