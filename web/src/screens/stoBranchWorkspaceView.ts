const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const branchStatuses = [
  ['new','Новые запросы'],['clarify','Уточняем'],['expected','Ожидаем машины'],
  ['arrived','Машины прибыли'],['diagnostics','Диагностика'],['in_work','В ремонте'],
  ['waiting_part','Ожидают запчасти'],['agreeing','Согласование'],['ready','Работы завершены'],
] as const;
type Status=typeof branchStatuses[number][0];
export type StoBranchView = {
  organizationId:string; asOf:string; branches:{centerId:string;name:string;address:string}[];
  selected:null|{centerId:string;since:string;coverage:'current_legal_period_operational_only';counts:Record<Status,number>};
};
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&UUID.test(x);
const date=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
function fail():never {throw new Error('Не удалось подтвердить область данных филиала');}
export function decodeStoBranchWorkspace(raw:unknown,organizationId:string,centerId:string|null):StoBranchView {
  if(!uuid(organizationId)||!object(raw)||raw.organizationId!==organizationId||
    !date(raw.asOf)||!Array.isArray(raw.branches)||raw.branches.length<1||raw.branches.length>50)fail();
  const ids=new Set<string>();
  const branches=raw.branches.map(x=>{
    if(!object(x)||!uuid(x.centerId)||ids.has(x.centerId)||typeof x.name!=='string'||
      !x.name.trim()||x.name.length>500||typeof x.address!=='string'||x.address.length>2000)fail();
    ids.add(x.centerId);
    return {centerId:x.centerId,name:x.name,address:x.address};
  });
  const result:StoBranchView={organizationId,asOf:raw.asOf,branches,selected:null};
  if(centerId===null){if(raw.selected!==null)fail();return result;}
  const s=raw.selected;
  if(!uuid(centerId)||!ids.has(centerId)||!object(s)||s.centerId!==centerId||
    s.coverage!=='current_legal_period_operational_only'||!date(s.since)||
    Date.parse(s.since)>Date.parse(raw.asOf)||!object(s.counts)||
    Object.keys(s.counts).length!==branchStatuses.length)fail();
  const counts={} as Record<Status,number>;
  for(const [key] of branchStatuses){
    const value=s.counts[key];
    if(!Object.hasOwn(s.counts,key)||typeof value!=='number'||!Number.isSafeInteger(value)||value<0)fail();
    counts[key]=value;
  }
  result.selected={centerId,since:s.since,coverage:'current_legal_period_operational_only',counts};
  return result;
}
