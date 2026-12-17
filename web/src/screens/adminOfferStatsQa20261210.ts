export type OfferDraft={audience:string;version:string;summary:string;body:string;effectiveAt:string};
export type PublicationBoundary={audience:string;requiresNotice:boolean;earliestAt:string};
export function validBoundary(value:unknown,audience:string):value is PublicationBoundary{
  const v=value as PublicationBoundary|null;
  return !!v&&v.audience===audience&&typeof v.requiresNotice==='boolean'&&typeof v.earliestAt==='string'&&Number.isFinite(Date.parse(v.earliestAt));
}
export function firstMoscowPublicationDay(earliestAt:string):string{
  const ms=Date.parse(earliestAt);
  if(!Number.isFinite(ms))return '';
  return new Date(Math.ceil((ms+3*3600000)/86400000)*86400000).toISOString().slice(0,10);
}
export function offerMoscowTime(value:unknown):string{
  const ms=typeof value==='string'?Date.parse(value):NaN;
  return Number.isFinite(ms)?new Date(ms).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК':'Дата не подтверждена';
}
export function validOfferDate(day:string,minDay:string):boolean{
  if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!minDay||day<minDay)return false;
  const ms=Date.parse(day+'T00:00:00Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===day;
}
export function validOfferVersion(value:string):boolean{return value.trim().length>0&&value.trim().length<=20;}
export function validOfferEdition(value:any,audience:string,id?:string):boolean{
  return !!value&&value.audience===audience&&(id===undefined||value.id===id)&&typeof value.version==='string'&&!!value.version.trim()&&typeof value.body==='string'&&!!value.body.trim()&&Number.isFinite(Date.parse(value.effective_at));
}
export function statsMaximum(rows:{created:number}[]):number{return rows.reduce((max,row)=>Math.max(max,row.created),0);}
export function validStatsNumbers(value:unknown,keys:string[],nullable:string[]=[]):boolean{
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const record=value as Record<string,unknown>;
  return keys.every(k=>typeof record[k]==='number'&&Number.isFinite(record[k])||nullable.includes(k)&&record[k]===null);
}
