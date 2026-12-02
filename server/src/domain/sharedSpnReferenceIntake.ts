import { createHash } from 'node:crypto';
import type { Db } from '../db/index.ts';
function str(v:unknown,max:number):string{
  if(typeof v!=='string'||!v.trim()||v.length>max||/[\u0000-\u001f\u007f]/.test(v))throw Error('Invalid SPN reference field');
  return v.trim();
}
function obj(v:unknown):Record<string,unknown>{
  if(!v||typeof v!=='object'||Array.isArray(v))throw Error('Expected object');
  return v as Record<string,unknown>;
}
function https(v:unknown){
  const s=str(v,2000),url=new URL(s);
  if(url.protocol!=='https:'||url.username||url.password)throw Error('HTTPS evidence required');
  return s;
}
export function inspectSpnReference(raw:string){
  if(Buffer.byteLength(raw,'utf8')>50_000_000)throw Error('File too large');
  const input=obj(JSON.parse(raw));
  if(input.schema!==1||input.kind!=='spn-reference-candidates'||!Array.isArray(input.records)||!input.records.length||input.records.length>100000)throw Error('Invalid SPN reference package');
  const source=https(input.source),credit=str(input.credit,1000);
  const records=new Map<string,{spn:number;system:string;title_ru:string;source:string;locator:string}>();
  for(const item of input.records){
    const r=obj(item),spn=r.spn;
    if(typeof spn!=='number'||!Number.isInteger(spn)||spn<0||spn>524287||'fmi' in r||'code' in r||r.evidence!=='candidate')throw Error('SPN reference only; no DTC or FMI allowed');
    const record={spn,system:str(r.system,120),title_ru:str(r.title_ru,500),source:https(r.source),locator:str(r.locator,1000)};
    if(record.source!==source||!record.locator.includes(credit))throw Error('Source attribution mismatch');
    records.set(createHash('sha256').update(JSON.stringify(record)).digest('hex'),record);
  }
  return {received:input.records.length,uniqueSpn:new Set([...records.values()].map(r=>r.spn)).size,records:[...records.entries()],source,credit};
}
export async function stageSpnReference(db:Db,raw:string){
  const report=inspectSpnReference(raw);
  return db.tx(async q=>{
    let inserted=0;
    for(let i=0;i<report.records.length;i+=100){
      const params:unknown[]=[],values:string[]=[];
      for(const [id,r] of report.records.slice(i,i+100)){
        const n=params.length;
        params.push(id,r.spn,r.system,r.title_ru,r.source,r.locator);
        values.push('('+Array.from({length:6},(_,j)=>'$'+(n+j+1)).join(',')+')');
      }
      const result=await q.query('insert into diagnostic_spn_reference_candidates(id,spn,system_name,title_ru,source_url,source_locator) values '+values.join(',')+' on conflict (id) do nothing returning id',params);
      inserted+=result.length;
    }
    return {inserted,alreadyPresent:report.records.length-inserted,uniqueSpn:report.uniqueSpn,published:false};
  });
}
