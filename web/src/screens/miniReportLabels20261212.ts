const outcomes=new Map<string,string>([
  ['DECODED','Запись разобрана'],
  ['PARTIAL','Запись разобрана частично'],
  ['REJECTED','Запись отклонена при разборе'],
  ['UNRECOGNIZED','Формат записи не распознан'],
]);
const routes=new Map<string,string>([
  ['TRUCK_PORT','Диагностический разъём тягача'],
  ['TRAILER_FRONT','Передний разъём прицепа'],
  ['TRAILER_SIDE','Боковой разъём прицепа'],
  ['TRAILER_DIRECT','Прямое подключение к блоку прицепа'],
  ['TRUCK_UNKNOWN','Точка подключения к тягачу не указана'],
  ['TRAILER_UNKNOWN','Точка подключения к прицепу не указана'],
]);
const devices=new Map<string,string>([['TRAKSOS','TrakSOS'],['AUTOCOM','Autocom']]);
const types=new Map<string,string>([['TRUCK','Тягач'],['TRAILER','Прицеп']]);

export const miniOutcomeLabel=(value:string)=>outcomes.get(value)??'Результат разбора не указан';
export const miniRouteLabel=(value:string)=>routes.get(value)??'Точка подключения не указана';
export const miniAdapterLabel=(value:string)=>devices.get(value)??'Источник записи не указан';
export const miniVehicleLabel=(value:string)=>types.get(value)??'Тип техники не указан';
export const miniFormatLabel=(value:string)=>value&&value!=='UNKNOWN'?value.replace(/_/g,' '):'Формат не указан';
