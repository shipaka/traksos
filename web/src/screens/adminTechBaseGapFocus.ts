export type MaterialGap = {brand:string;model:string;year:number;service:string};
export type MaterialGapSort = 'catalog'|'coverage';

const serviceLabels:ReadonlyMap<string,string>=new Map([
 ['electric','Электрика'],['air','Пневматика'],['pneumatic','Пневматика'],
 ['hydraulics','Гидравлика'],['hydraulic','Гидравлика'],['engine','Двигатель'],
 ['diag','Диагностика'],['gearbox','КПП'],['brakes','Тормоза'],['chassis','Ходовая'],
 ['tyre','Шиномонтаж'],['tires','Шиномонтаж'],['ecu','Блоки управления'],
 ['autonomy','Автономки и отопление'],['heater','Автономки и отопление'],
 ['consult','Консультация'],['other','Другое'],
]);
export const materialGapService=(service:string)=>serviceLabels.get(service)??service;
const scope=({brand,model,year}:MaterialGap)=>[brand,model,year].join(':');
export function focusMaterialGaps(rows:readonly MaterialGap[],serviceLabel:string,sort:MaterialGapSort){
 // Count distinct directions, not requests or people. Legacy aliases share a direction.
 const directions=new Map<string,Set<string>>();
 for(const row of rows){
  const key=scope(row),set=directions.get(key)??new Set<string>();
  set.add(materialGapService(row.service));directions.set(key,set);
 }
 const count=(row:MaterialGap)=>directions.get(scope(row))?.size??0;
 const options=[...new Set(rows.map(r=>materialGapService(r.service)))].sort((a,b)=>a.localeCompare(b,'ru'));
 const visible=rows.filter(r=>!serviceLabel||materialGapService(r.service)===serviceLabel);
 if(sort==='coverage')visible.sort((a,b)=>count(b)-count(a));
 return {options,visible,count};
}
