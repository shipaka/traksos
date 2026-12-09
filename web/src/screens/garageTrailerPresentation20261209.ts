type TrailerIdentity={brand:string;model:string;plate:string;year:number|null};
type Draft={brand:string;model:string;plate:string;year:string};
type CoupledTrailer=TrailerIdentity&{id:string;truck_id:string|null;truck_label:string|null;archived_at:string|null};
export function trailerLabel(t:TrailerIdentity){return [t.brand,t.model,t.plate].filter(Boolean).join(' · ');}
export function trailerMatches(t:TrailerIdentity,query:string){
 const norm=(value:string)=>value.toLocaleLowerCase('ru-RU').replace(/\s+/g,'');
 return norm([t.brand,t.model,t.plate,t.year??''].join(' ')).includes(norm(query));
}
export function trailerDraft(t:TrailerIdentity):Draft{return {brand:t.brand,model:t.model,plate:t.plate,year:t.year?.toString()??''};}
export function trailerDraftChanged(a:Draft,b:Draft){return a.brand!==b.brand||a.model!==b.model||a.plate!==b.plate||a.year!==b.year;}
export function validTrailerYear(year:string){return year===''||(/^\d{4}$/.test(year)&&Number(year)>=1960&&Number(year)<=2100);}
export function occupiedByOther<T extends CoupledTrailer>(rows:readonly T[],id:string,truckId:string){
 return truckId?rows.find(t=>t.id!==id&&!t.archived_at&&t.truck_id===truckId):undefined;
}
export function archiveTrailerPrompt(t:CoupledTrailer){
 if(t.archived_at)return 'Восстановить карточку?';
 return 'Перенести прицеп в архив? История сохранится.'+(t.truck_id?' Текущая сцепка с тягачом '+(t.truck_label||'без доступного названия')+' будет завершена.':'');
}
