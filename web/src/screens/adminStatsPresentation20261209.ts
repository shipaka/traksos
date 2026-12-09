const sectionFields={
 today:['orders','mastersOnline','towOnline','disputesOpen','modOpen'],
 money:['paidMonth','platformMonth','toPayout','frozen','awaitingConfirmation','cashDebts'],
 work:['mastersOnline','towOnline','arriveMedianMin','consultToVisit','newClients'],
 quality:['disputesOpen','dropsMonth','completedMonth','performersRating','repeat'],
} as const;
const nullable=new Set(['arriveMedianMin','consultToVisit','performersRating','repeat']);
export function validAdminSummarySection(section:keyof typeof sectionFields,value:unknown):boolean{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const r=value as Record<string,unknown>;
 return sectionFields[section].every(k=>{const v=r[k];return (nullable.has(k)&&v===null)||(typeof v==='number'&&Number.isFinite(v));});
}
export type AdminStatsDay={day:string;created:number;completed:number;no_performer:number};
const parseInstant=(v:unknown)=>typeof v==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(v)?Date.parse(v):NaN;
const mskDay=(ms:number)=>new Date(ms+3*3600000).toISOString().slice(0,10);
export function formatAdminStatsMsk(value:unknown){
 const ms=parseInstant(value);
 return Number.isFinite(ms)?new Date(ms).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК':'граница не предоставлена';
}
export function fillAdminStatsDays(rows:AdminStatsDay[],since:unknown,asOf:unknown):AdminStatsDay[]|null{
 const start=parseInstant(since),end=parseInstant(asOf);
 if(!Number.isFinite(start)||!Number.isFinite(end)||end<start||end-start>365*86400000||!Array.isArray(rows))return null;
 const first=mskDay(start),last=mskDay(end);
 const byDay=new Map<string,AdminStatsDay>();
 for(const r of rows){
   if(!r||typeof r.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.day)||r.day<first||r.day>last||byDay.has(r.day)||
      ![r.created,r.completed,r.no_performer].every(v=>Number.isSafeInteger(v)&&v>=0))return null;
   const dt=Date.parse(r.day+'T00:00:00Z');
   if(!Number.isFinite(dt)||new Date(dt).toISOString().slice(0,10)!==r.day)return null;
   byDay.set(r.day,r);
 }
 const result:AdminStatsDay[]=[];
 for(let ms=Date.parse(first+'T00:00:00Z');ms<=Date.parse(last+'T00:00:00Z');ms+=86400000){
   const day=new Date(ms).toISOString().slice(0,10);
   result.push(byDay.get(day)??{day,created:0,completed:0,no_performer:0});
 }
 return result;
}
export function adminAverageCheck(value:unknown,completed:unknown,format:(v:number)=>string){
 return typeof completed==='number'&&completed>0&&typeof value==='number'&&Number.isFinite(value)?format(value):'—';
}
