import { open } from 'node:fs/promises';
import { MINI_REFERENCE_MAX_BYTES, parseMiniReferenceSnapshot, type MiniReferenceSnapshot, type MiniReferenceRow } from '../domain/miniReferenceSnapshot.ts';
import { bad, forbidden, type Router, type AuthedCtx } from './router.ts';

// Operator-provisioned, checksum-pinned local file; never a request-supplied path or URL.
// Research remains admin-only, independent of published TechBase DTC revisions.
export function createMiniRepairReviewLoader(path?:string,digest?:string){
  let pending:Promise<MiniReferenceSnapshot>|undefined;
  let unavailableReason:'not_configured'|'snapshot_rejected'=!path&&!digest?'not_configured':'snapshot_rejected';
  const load=async():Promise<MiniReferenceSnapshot|null>=>{
    if(!path||!digest||!/^[a-f0-9]{64}$/.test(digest))return null;
    if(!pending)pending=(async()=>{
      const fd=await open(path,'r');
      try{
        const stat=await fd.stat();
        if(!stat.isFile()||stat.size<1||stat.size>MINI_REFERENCE_MAX_BYTES)throw Error('size');
        const raw=Buffer.alloc(stat.size+1);
        let offset=0;
        while(offset<raw.length){
          const {bytesRead}=await fd.read(raw,offset,raw.length-offset,null);
          if(!bytesRead)break;
          offset+=bytesRead;
        }
        if(offset!==stat.size)throw Error('changed');
        const snapshot=parseMiniReferenceSnapshot(raw.subarray(0,offset),digest);
        if(snapshot.schema!==2)throw Error('schema');
        return snapshot;
      }finally{await fd.close();}
    })();
    try{return await pending;}catch{pending=undefined;unavailableReason='snapshot_rejected';return null;}
  };
  return Object.assign(load,{unavailableReason:()=>unavailableReason});
}
function arg(q:URLSearchParams,key:string,max:number):string{
  const v=q.getAll(key);
  if(v.length>1)throw bad('validation','Повтор параметра '+key);
  const s=v[0]??'';
  if(s.length>max||s!==s.trim()||/[\u0000-\u001f\u007f-\u009f]/.test(s))throw bad('validation','Неверный параметр '+key);
  return s;
}
type Filter='all'|'repair'|'missing'|'measurements'|'wiring'|'reviewed';
function count(rows:readonly MiniReferenceRow[]){
  return {total:rows.length,repair:rows.filter(r=>r.repair).length,
    missing:rows.filter(r=>!r.repair).length,measurements:rows.filter(r=>r.repair?.measurements.length).length,
    wiring:rows.filter(r=>r.repair?.wiring).length,reviewed:rows.filter(r=>r.repair?.originalPageReviewed).length};
}
export function searchMiniRepairReview(snapshot:MiniReferenceSnapshot|null,roles:string[],q:URLSearchParams){
  if(!roles.includes('admin'))throw forbidden();
  for(const key of q.keys())if(!['family','format','code','filter','page'].includes(key))throw bad('validation','Неизвестный параметр');
  const family=arg(q,'family',128),format=arg(q,'format',64),code=arg(q,'code',64);
  const filter=(arg(q,'filter',16)||'all') as Filter;
  const p=arg(q,'page',6)||'1',page=Number(p);
  if(!['all','repair','missing','measurements','wiring','reviewed'].includes(filter)||!/^\d+$/.test(p)||!Number.isSafeInteger(page)||page<1||page>5000)
    throw bad('validation','Неверный фильтр или страница');
  if(family&&!/^(vendor|bulletin|trailer|auxiliary):[A-Z0-9_]+$/.test(family))throw bad('validation','Неверное семейство');
  if(format&&!/^[a-z0-9_]+$/.test(format))throw bad('validation','Неверный формат');
  if(!snapshot)return {available:false as const,publication:'research_only' as const};
  const rows=snapshot.rows;
  const groups=new Map<string,MiniReferenceRow[]>();
  for(const row of rows){const a=groups.get(row.family);if(a)a.push(row);else groups.set(row.family,[row]);}
  const scoped=rows.filter(r=>(!family||r.family===family)&&(!format||r.format===format)&&(!code||r.code===code));
  const matches=scoped.filter(r=>switchFilter(r,filter));
  const pageSize=25;
  return {available:true as const,publication:snapshot.publication,sha256:snapshot.sha256,
    counts:count(rows),families:[...groups].map(([family,items])=>({family,...count(items),formats:[...new Set(items.map(r=>r.format))].sort()})),
    formats:[...new Set((family?groups.get(family)??[]:rows).map(r=>r.format))].sort(),
    total:matches.length,searchCounts:count(matches),page,pageSize,hasMore:page*pageSize<matches.length,
    records:matches.slice((page-1)*pageSize,page*pageSize)};
}
function switchFilter(r:MiniReferenceRow,f:Filter):boolean{
  switch(f){
    case 'all':return true;
    case 'repair':return !!r.repair;
    case 'missing':return !r.repair;
    case 'measurements':return !!r.repair?.measurements.length;
    case 'wiring':return !!r.repair?.wiring;
    case 'reviewed':return !!r.repair?.originalPageReviewed;
  }
}
export function registerMiniRepairReviewRoutes(r:Router,load:(()=>Promise<MiniReferenceSnapshot|null>)&{unavailableReason?:()=>string}=createMiniRepairReviewLoader(process.env.MINI_REPAIR_SNAPSHOT_PATH,process.env.MINI_REPAIR_SNAPSHOT_SHA256)){
  r.get('/api/admin/mini-research/repair-catalog',['admin'],async(c:AuthedCtx)=>{
    if(!c.user.roles.includes('admin'))throw forbidden();
    const snapshot=await load();
    const result=searchMiniRepairReview(snapshot,c.user.roles,c.query);
    return result.available?result:{...result,reason:load.unavailableReason?.()==='not_configured'?'not_configured':'snapshot_rejected'};
  });
}
