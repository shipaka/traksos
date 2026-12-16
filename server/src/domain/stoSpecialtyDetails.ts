// Explicit stationary subtypes. Never infer a specific service from a broad category.
// The server and browser copies are checked for parity in the HTTP regression.
export const STO_DETAIL: Readonly<Record<string,{parent:'refrigeration'|'truck_wash';label:string}>> = {
  ref_diag:{parent:'refrigeration',label:'Диагностика холодильной установки'},
  ref_repair:{parent:'refrigeration',label:'Ремонт холодильной установки'},
  ref_electric:{parent:'refrigeration',label:'Электрика и управление рефрижератора'},
  ref_refrigerant:{parent:'refrigeration',label:'Обслуживание и заправка хладагента'},
  ref_heatcool:{parent:'refrigeration',label:'Отопление и охлаждение рефрижератора'},
  wash_tractor:{parent:'truck_wash',label:'Мойка тягача'},
  wash_trailer:{parent:'truck_wash',label:'Мойка прицепа / полуприцепа'},
  wash_train:{parent:'truck_wash',label:'Мойка автопоезда'},
  wash_inside:{parent:'truck_wash',label:'Внутренняя мойка кузова / рефрижератора'},
  wash_chassis:{parent:'truck_wash',label:'Мойка шасси'},
  wash_engine:{parent:'truck_wash',label:'Мойка двигателя'},
  wash_tank:{parent:'truck_wash',label:'Мойка цистерны'},
  wash_sanitary:{parent:'truck_wash',label:'Санитарная обработка'}
};
export function specialtyParent(need:string):string|undefined {
  return Object.hasOwn(STO_DETAIL,need)?STO_DETAIL[need].parent:undefined;
}
const offered=(staff:Record<string,unknown>|null|undefined,key:string)=>
  !!staff&&Object.hasOwn(staff,key)&&(staff[key]==='own'||staff[key]==='invite');
export function declaredStoNeed(staff:Record<string,unknown>|null|undefined,need:string):boolean{
  const parent=specialtyParent(need);
  return offered(staff,need)&&(!parent||offered(staff,parent));
}
export function cleanStoStaff<T extends string>(staff:Record<string,T>):Record<string,T>{
  const next={...staff};
  for(const [key,{parent}] of Object.entries(STO_DETAIL))
    if(!offered(next,parent))delete next[key];
  return next;
}
export const STO_DETAIL_LABELS:Record<string,string>=Object.fromEntries(Object.entries(STO_DETAIL).map(([key,v])=>[key,v.label]));
