// P9-03: strict boundary between UI and the optional correction API.
export type EntranceStatus='pending'|'approved'|'rejected'|'stale';
export const entranceStatuses:EntranceStatus[]=['pending','approved','rejected','stale'];
export const entranceStatusLabel:Record<EntranceStatus,string>={
  pending:'На проверке',approved:'Исправление подтверждено',rejected:'Отклонено',stale:'Карточка СТО изменилась',
};
type Obj=Record<string,unknown>;
export type EntrancePoint={lat:number;lng:number};
export type EntranceAck={id:string;centerId:string;status:EntranceStatus;createdAt:string;decidedAt:string|null};
export type EntranceCursor={createdAt:string;id:string};
export type EntranceReview=EntranceAck & {
  centerName:string;base:{name:string;address:string;lat:number|null;lng:number|null};
  proposal:{point:EntrancePoint|null;landmark:string|null;source:string;reference:string};
  decision:{decision:EntranceStatus|'approve'|'reject';note:string;point?:EntrancePoint;source?:string;reference?:string}|null;
};
const object=(v:unknown):Obj|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Obj:null;
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max;
export const entranceUuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export const directoryEntranceId=(v:unknown):v is string=>typeof v==='string'&&v.length<=120&&/^directory:[a-z0-9-]+$/.test(v);
const targetId=(v:unknown):v is string=>entranceUuid(v)||directoryEntranceId(v);
const date=(v:unknown):v is string=>text(v,80)&&Number.isFinite(Date.parse(v));
const status=(v:unknown):v is EntranceStatus=>typeof v==='string'&&entranceStatuses.includes(v as EntranceStatus);
const point=(v:unknown):EntrancePoint|null=>{
  const p=object(v);
  if(!p||typeof p.lat!=='number'||typeof p.lng!=='number'||!Number.isFinite(p.lat)||!Number.isFinite(p.lng)||
     Math.abs(p.lat)>90||Math.abs(p.lng)>180||(p.lat===0&&p.lng===0))return null;
  return {lat:p.lat,lng:p.lng};
};
export function parseEntranceFields(lat:string,lng:string):EntrancePoint|null|undefined {
  if(!lat.trim()&&!lng.trim())return null;
  const decimal=/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/;
  if(!decimal.test(lat.trim())||!decimal.test(lng.trim()))return undefined;
  return point({lat:Number(lat.trim().replace(',','.')),lng:Number(lng.trim().replace(',','.'))})??undefined;
}
export function decodeEntranceAck(v:unknown,centerId?:string):EntranceAck|null {
  const x=object(v);
  if(!x||!entranceUuid(x.id)||!targetId(x.centerId)||(centerId!==undefined&&x.centerId!==centerId)||
    !status(x.status)||!date(x.createdAt)||(x.status==='pending'?x.decidedAt!==null:!date(x.decidedAt)))return null;
  return {id:x.id,centerId:x.centerId,status:x.status,createdAt:x.createdAt,decidedAt:x.decidedAt as string|null};
}
export function decodeEntranceMine(v:unknown,centerId:string):EntranceAck[] {
  if(!Array.isArray(v)||v.length>50)throw Error('Некорректный ответ истории');
  const rows=v.map(x=>decodeEntranceAck(x,centerId));
  if(rows.some(x=>x===null)||new Set(rows.map(x=>x?.id)).size!==rows.length)throw Error('Некорректный ответ истории');
  return rows as EntranceAck[];
}
function decodeReview(v:unknown,filter:EntranceStatus):EntranceReview|null {
  const a=decodeEntranceAck(v),x=object(v);
  if(!a||!x||a.status!==filter||!text(x.centerName,200))return null;
  const b=object(x.base),p=object(x.proposal);
  if(!b||!p||!text(b.name,200)||!text(b.address,400)||
      !(b.lat===null||(typeof b.lat==='number'&&Number.isFinite(b.lat)&&Math.abs(b.lat)<=90))||
      !(b.lng===null||(typeof b.lng==='number'&&Number.isFinite(b.lng)&&Math.abs(b.lng)<=180))||
      !(p.landmark===null||text(p.landmark,300))||!text(p.source,40)||
      !['site_visit','public_map','center_information','other'].includes(p.source)||!text(p.reference,500))return null;
  const pp=point(p.point);
  if(p.point!==null&&!pp)return null;
  if(!pp&&!p.landmark)return null;
  let decision:EntranceReview['decision']=null;
  if(a.status!=='pending'){
    const d=object(x.decision),expected=a.status==='approved'?'approve':a.status==='rejected'?'reject':'stale';
    if(!d||d.decision!==expected||!text(d.note,500))return null;
    if(expected==='approve'){
      const dp=point(d.point);
      if(!dp||d.confirmed!==true||!text(d.source,40)||
          !['official_registry','site_visit','verified_document'].includes(d.source)||!text(d.reference,500))return null;
      decision={decision:'approve',note:d.note,point:dp,source:d.source,reference:d.reference};
    }else decision={decision:expected,note:d.note};
  }else if(x.decision!==null)return null;
  return {...a,centerName:x.centerName,base:{name:b.name,address:b.address,lat:b.lat as number|null,lng:b.lng as number|null},
    proposal:{point:pp,landmark:p.landmark as string|null,source:p.source,reference:p.reference},decision};
}
export function decodeEntranceQueue(v:unknown,filter:EntranceStatus):{items:EntranceReview[];next:EntranceCursor|null}{
  const x=object(v);
  if(!x||!Array.isArray(x.items)||x.items.length>50)throw Error('Некорректный ответ очереди');
  const items=x.items.map(row=>decodeReview(row,filter));
  if(items.some(row=>row===null)||new Set(items.map(row=>row?.id)).size!==items.length)throw Error('Некорректный ответ очереди');
  const n=object(x.next);
  if(x.next!==null&&(!n||!date(n.createdAt)||!entranceUuid(n.id)||n.id!==items.at(-1)?.id))
    throw Error('Некорректная страница очереди');
  return {items:items as EntranceReview[],next:n?{createdAt:n.createdAt as string,id:n.id as string}:null};
}
