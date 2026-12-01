export type PassportSource='order'|'booking';
export type PassportOutcome='solved'|'cause_found'|'not_found'|'unknown'|'not_applicable'|'booking_closed';
export type PassportRow={source:PassportSource;id:string;service:string;finishedAt:string;outcome:PassportOutcome};
export type PassportCursor={at:string;source:PassportSource;id:string};
export type PassportPage={items:PassportRow[];nextCursor:PassportCursor|null};
export type PassportDetail={recordedWorkCategories:string[];billedMinutes:number|null};
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const source=(v:unknown):v is PassportSource=>v==='order'||v==='booking';
const date=(v:unknown):v is string=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v))return false;
  const t=new Date(v);return Number.isFinite(+t)&&t.toISOString()===v;
};
const exact=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(v)&&date(v.slice(0,23)+'Z');
const outcomes=['solved','cause_found','not_found','unknown','not_applicable','booking_closed'];
export const passportKey=(r:{source:PassportSource;id:string})=>r.source+':'+r.id;
function decodeRow(v:unknown):PassportRow|null{
  if(!obj(v)||!source(v.source)||!uuid(v.id)||!date(v.finishedAt)||typeof v.service!=='string'||
    !/^[a-z_]{1,40}$/.test(v.service)||typeof v.outcome!=='string'||!outcomes.includes(v.outcome))return null;
  if(v.source==='booking'?(v.service!=='service'||v.outcome!=='booking_closed'):
    (v.outcome==='booking_closed'||((v.service==='tow'||v.service==='consult')!==(v.outcome==='not_applicable'))))return null;
  return {source:v.source,id:v.id,service:v.service,finishedAt:v.finishedAt,outcome:v.outcome as PassportOutcome};
}
export function decodePassportPage(v:unknown,vehicleId:string,limit:number,previous:PassportCursor|null):PassportPage|null{
  if(!obj(v)||v.vehicleId!==vehicleId||v.scope!=='closed_platform_records'||v.installedPartsCoverage!=='unavailable'||
    v.mileageCoverage!=='unavailable'||typeof v.hasMore!=='boolean'||!Array.isArray(v.items)||v.items.length>limit)return null;
  const items:PassportRow[]=[],keys=new Set<string>();
  for(const raw of v.items){
    const row=decodeRow(raw);if(!row||keys.has(passportKey(row)))return null;
    if(items.length&&row.finishedAt>items[items.length-1].finishedAt)return null;
    keys.add(passportKey(row));items.push(row);
  }
  if(!v.hasMore)return v.nextCursor===null?{items,nextCursor:null}:null;
  const c=v.nextCursor,last=items[items.length-1];
  if(items.length!==limit||!last||!obj(c)||!exact(c.at)||!source(c.source)||!uuid(c.id)||
    c.source!==last.source||c.id!==last.id||c.at.slice(0,23)+'Z'!==last.finishedAt)return null;
  if(previous&&(c.at>previous.at||(c.at===previous.at&&passportKey(c)<=passportKey(previous))))return null;
  return {items,nextCursor:{at:c.at,source:c.source,id:c.id}};
}
const categories=['Диагностика','Электрика','Пневматика','Двигатель','КПП','Тормоза','Ходовая','Шины','Гидравлика','Сварка','Замена масла и фильтров'];
export function decodePassportDetail(v:unknown,vehicleId:string,row:PassportRow):PassportDetail|null{
  if(!obj(v)||v.vehicleId!==vehicleId||v.source!==row.source||v.id!==row.id||v.finishedAt!==row.finishedAt||
    v.outcome!==row.outcome||(row.source==='order'&&v.service!==row.service)||v.installedPartsCoverage!=='unavailable'||
    v.mileageCoverage!=='unavailable'||v.documentsCoverage!=='unavailable'||v.categoriesMayBeIncomplete!==true||
    !Array.isArray(v.recordedWorkCategories)||v.recordedWorkCategories.length>categories.length)return null;
  const work=v.recordedWorkCategories;
  if(work.some(x=>typeof x!=='string'||!categories.includes(x))||new Set(work).size!==work.length||
    v.workEvidence!==(work.length?'recorded_categories_in_closed_booking':'unavailable')||
    (row.source==='order'&&work.length))return null;
  const minutes=v.billedMinutes;
  if(minutes!==null&&(typeof minutes!=='number'||!Number.isSafeInteger(minutes)||minutes<30||minutes>6000000||
    minutes%30!==0||row.source!=='order'||row.outcome==='not_applicable'))return null;
  return {recordedWorkCategories:[...work],billedMinutes:minutes as number|null};
}
export function passportListPath(vehicleId:string,limit:number,cursor:PassportCursor|null){
  const q=new URLSearchParams({limit:String(limit)});
  if(cursor){q.set('cursorAt',cursor.at);q.set('cursorSource',cursor.source);q.set('cursorId',cursor.id);}
  return '/api/vehicles/'+encodeURIComponent(vehicleId)+'/maintenance-passport?'+q.toString();
}
