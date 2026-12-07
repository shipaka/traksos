import { createHash } from 'node:crypto';
import { TextDecoder } from 'node:util';

// Separate local research snapshot. Not a DTC, approved threshold, or VIN fitment registry.
export const MINI_MANUAL_MAX_BYTES=4*1024*1024;
const MAX_ROWS=10000;
const SYSTEMS=new Set(['ENGINE','TRANSMISSION','BRAKES','AFTERTREATMENT','SUSPENSION','INSTRUMENTS','VEHICLE_CONTROL','BODY','RETARDER','UNKNOWN']);
const KINDS=new Set(['specification','circuit','conflict','reference']);
const fields=['group','title','maker','model','system','kind','label','value','scope','source'] as const;
export type MiniManualFact=Readonly<{
  group:string;title:string;maker:string;model:string|null;system:string;
  kind:string;label:string;value:string;scope:string;source:string;
}>;
function fail(message:string):never {throw new Error('Mini manual facts: '+message);}
function object(value:unknown,keys:readonly string[]):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))fail('expected object');
  const obj=value as Record<string,unknown>;
  if(Object.keys(obj).length!==keys.length||keys.some(k=>!Object.hasOwn(obj,k)))fail('unexpected fields');
  return obj;
}
function str(value:unknown,max:number,label:string):string{
  if(typeof value!=='string'||!value.trim()||value.length>max||value!==value.trim()||/[\u0000-\u001f\u007f-\u009f]/.test(value))fail('invalid '+label);
  return value;
}
function source(value:unknown):string{
  const s=str(value,2048,'source');
  let u:URL;
  try {u=new URL(s);} catch {return fail('invalid source URL');}
  if(u.protocol!=='https:'||!u.hostname||u.username||u.password)fail('source must use HTTPS without credentials');
  return s; // Never fetch source URLs during ingestion.
}
function key(r:Pick<MiniManualFact,'group'|'label'>):string{return JSON.stringify([r.group,r.label]);}
function compare(a:MiniManualFact,b:MiniManualFact):number{
  for(const field of ['group','label'] as const){
    if(a[field]<b[field])return -1;
    if(a[field]>b[field])return 1;
  }
  return 0;
}
export function parseMiniManualFacts(raw:Uint8Array,expectedSha256?:string){
  if(!raw.byteLength||raw.byteLength>MINI_MANUAL_MAX_BYTES)fail('invalid payload size');
  const sha256=createHash('sha256').update(raw).digest('hex');
  if(expectedSha256!==undefined&&(!/^[a-f0-9]{64}$/.test(expectedSha256)||sha256!==expectedSha256))fail('checksum mismatch');
  const root=object(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)),['schema','publication','recordType','rowCount','rows']);
  if(root.schema!==1||root.publication!=='research_only'||root.recordType!=='manual_facts')fail('unsupported schema or publication state');
  if(!Array.isArray(root.rows)||root.rows.length<1||root.rows.length>MAX_ROWS||root.rowCount!==root.rows.length)fail('row count mismatch');
  const rows:MiniManualFact[]=[];
  const keys=new Set<string>();
  const groups=new Map<string,string>();
  for(const input of root.rows){
    const o=object(input,fields);
    const group=str(o.group,96,'group');
    if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(group))fail('invalid group');
    const system=str(o.system,64,'system'),kind=str(o.kind,32,'kind');
    if(!SYSTEMS.has(system)||!KINDS.has(kind))fail('invalid system or kind');
    const row=Object.freeze({
      group,title:str(o.title,512,'title'),maker:str(o.maker,128,'maker'),
      model:o.model===null?null:str(o.model,128,'model'),system,kind,
      label:str(o.label,512,'label'),value:str(o.value,4096,'value'),
      scope:str(o.scope,4096,'scope'),source:source(o.source)
    });
    const metadata=JSON.stringify([row.title,row.maker,row.model,row.system,row.scope]);
    const old=groups.get(group);
    if(old!==undefined&&old!==metadata)fail('inconsistent group scope');
    groups.set(group,metadata);
    if(keys.has(key(row)))fail('duplicate key');
    if(rows.length&&compare(rows[rows.length-1],row)>=0)fail('unsorted rows');
    keys.add(key(row));rows.push(row);
  }
  return Object.freeze({schema:1 as const,publication:'research_only' as const,recordType:'manual_facts' as const,
    rowCount:rows.length,sha256,rows:Object.freeze(rows)});
}
export function createMiniManualFactsIndex(snapshot:ReturnType<typeof parseMiniManualFacts>){
  const groups=new Map<string,MiniManualFact[]>();
  for(const row of snapshot.rows){
    const list=groups.get(row.group)??[];
    list.push(row);groups.set(row.group,list);
  }
  return Object.freeze({
    groupIds:Object.freeze([...groups.keys()]),
    // Manual selection only, not automatic model/ECU matching.
    group(id:string):readonly MiniManualFact[]{return Object.freeze([...(groups.get(id)??[])]);}
  });
}
