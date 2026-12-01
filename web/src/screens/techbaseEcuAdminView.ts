type Obj=Record<string,unknown>;
const obj=(x:unknown):x is Obj=>!!x&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const hash=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const int=(x:unknown,max=2147483647):x is number=>typeof x==='number'&&Number.isInteger(x)&&x>=0&&x<=max;
const txt=(x:unknown,max:number):x is string=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
const day=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x);
const timestamp=(x:unknown):x is string=>typeof x==='string'&&x.length<=40&&Number.isFinite(Date.parse(x));
export type IndexRow={documentId:string;manufacturer:string;partNumber:string;aliases:string[];revision:string;
  sourceLocator:string;rightsReference:string;reviewedOn:string;documentDigest:string};
export type IndexState={generation:number;activeId:string|null};
export type IndexListItem={id:string;author_id:string;payload_digest:string;created_at:string;row_count:number;published:boolean};
export type IndexList=IndexState&{items:IndexListItem[];nextOffset:number|null};
export type IndexPreview=IndexState&{digest:string;rows:IndexRow[]};
export type IndexEvent={generation:number;action:'publish'|'revoke';actor_id:string;reason:string;created_at:string};
export type IndexDetail=IndexState&{id:string;authorId:string;digest:string;rows:IndexRow[]|null;events:IndexEvent[]};
function state(x:Obj):IndexState|null{
  return int(x.generation)&&(x.activeId===null||uuid(x.activeId))?{generation:x.generation,activeId:x.activeId}:null;
}
export function readSnapshotRows(x:unknown):IndexRow[]|null{
  if(!obj(x)||x.version!==1||!Array.isArray(x.rows)||!x.rows.length||x.rows.length>1000)return null;
  const seen=new Set<string>(),out:IndexRow[]=[];
  for(const row of x.rows){
    if(!obj(row)||!txt(row.documentId,100)||!txt(row.manufacturer,80)||!txt(row.partNumber,80)||
      !txt(row.revision,80)||!Array.isArray(row.aliases)||row.aliases.length>20||
      !row.aliases.every(a=>txt(a,80))||new Set(row.aliases).size!==row.aliases.length||
      row.aliases.includes(row.partNumber)||!txt(row.sourceLocator,100)||!txt(row.rightsReference,100)||
      !day(row.reviewedOn)||!hash(row.documentDigest))return null;
    const k=JSON.stringify([row.documentId,row.manufacturer,row.partNumber,row.revision]);
    if(seen.has(k))return null;seen.add(k);
    out.push({documentId:row.documentId,manufacturer:row.manufacturer,partNumber:row.partNumber,aliases:row.aliases,
      revision:row.revision,sourceLocator:row.sourceLocator,rightsReference:row.rightsReference,
      reviewedOn:row.reviewedOn,documentDigest:row.documentDigest});
  }
  return out;
}
export function readIndexList(x:unknown,offset:number):IndexList|null{
  if(!obj(x))return null;
  const s=state(x);
  if(!s||!Array.isArray(x.items)||x.items.length>50||
    !(x.nextOffset===null||(x.nextOffset===offset+50&&x.items.length===50)))return null;
  const ids=new Set<string>(),items:IndexListItem[]=[];
  for(const i of x.items){
    if(!obj(i)||!uuid(i.id)||ids.has(i.id)||!uuid(i.author_id)||!hash(i.payload_digest)||
      !timestamp(i.created_at)||!int(i.row_count,1000)||i.row_count===0||typeof i.published!=='boolean'||
      (i.id===s.activeId&&!i.published))return null;
    ids.add(i.id);items.push({id:i.id,author_id:i.author_id,payload_digest:i.payload_digest,
      created_at:i.created_at,row_count:i.row_count,published:i.published});
  }
  return {...s,items,nextOffset:x.nextOffset as number|null};
}
export function readIndexPreview(x:unknown):IndexPreview|null{
  if(!obj(x)||!hash(x.digest))return null;const s=state(x),rows=readSnapshotRows(x.snapshot);
  return s&&rows?{...s,digest:x.digest,rows}:null;
}
export function readIndexDetail(x:unknown,wanted:string):IndexDetail|null{
  if(!obj(x)||x.id!==wanted||!uuid(x.id)||!uuid(x.authorId)||!hash(x.digest)||!Array.isArray(x.events)||x.events.length>2)return null;
  const s=state(x),rows=x.snapshot===null?null:readSnapshotRows(x.snapshot);
  if(!s||(x.snapshot!==null&&!rows))return null;
  const events:IndexEvent[]=[];let last=0;
  for(const e of x.events){
    if(!obj(e)||!int(e.generation)||e.generation<=last||e.generation>s.generation||
      (e.action!=='publish'&&e.action!=='revoke')||!uuid(e.actor_id)||!txt(e.reason,500)||!timestamp(e.created_at))return null;
    last=e.generation;events.push({generation:last,action:e.action,actor_id:e.actor_id,reason:e.reason,created_at:e.created_at});
  }
  // The server history includes the publication of a replacement as a previous_id event.
  if(s.activeId===wanted&&(events.length!==1||events[0]?.action!=='publish'))return null;
  return {...s,id:x.id,authorId:x.authorId,digest:x.digest,rows,events};
}
export function importRows(text:string):unknown[]|null{
  if(!text.trim()||text.length>350000)return null;
  try{const x:unknown=JSON.parse(text);return Array.isArray(x)&&x.length>0&&x.length<=1000&&x.every(obj)?x:null;}catch{return null;}
}
export function indexDecision(d:IndexDetail,actorId:string,action:'publish'|'revoke',reason:string){
  const note=reason.trim();
  if(note.length<10||note.length>500||d.generation>=2147483647)return null;
  if(action==='revoke')return d.activeId===d.id?{id:d.id,expectedGeneration:d.generation,reason:note}:null;
  return d.rows&&d.authorId!==actorId&&!d.events.length&&d.activeId!==d.id?
    {id:d.id,digest:d.digest,expectedGeneration:d.generation,reason:note}:null;
}
export function readIndexAck(x:unknown,id:string,digest:string):boolean{
  return obj(x)&&uuid(x.id)&&(id===''||x.id===id)&&x.digest===digest;
}
export function readIndexTransition(x:unknown,old:IndexDetail,action:'publish'|'revoke'):boolean{
  return obj(x)&&x.generation===old.generation+1&&x.activeId===(action==='publish'?old.id:null);
}
