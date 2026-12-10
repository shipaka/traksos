export function researchGroupKey(group:Record<string,unknown>):string {
  return JSON.stringify(Object.keys(group).sort().map(key=>[key,group[key]]));
}
export function researchDecisionError(status:string,evidence:string,commit:string,version:string):string {
  if(!status)return 'Выберите статус.';
  if(evidence.trim().length>800)return 'Обоснование — до 800 символов.';
  if(commit.trim()&&!/^[0-9a-f]{40}$/.test(commit.trim()))return 'SHA должен содержать 40 строчных шестнадцатеричных символов.';
  if(['VERIFIED','RELEASED'].includes(status)&&(!evidence.trim()||!commit.trim()))return 'Укажите источник и SHA проверенного коммита.';
  if(status==='REJECTED'&&!evidence.trim())return 'Укажите причину отклонения.';
  if(status==='RELEASED'&&(!/^\d+$/.test(version)||!Number.isSafeInteger(Number(version))||Number(version)<1||Number(version)>2147483647))return 'Укажите действительный versionCode опубликованного APK.';
  return '';
}
export function researchHttps(value:string):boolean {
  try{const u=new URL(value);return u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password;}catch{return false;}
}
export function researchDate(value:string):string {
  const d=new Date(value);
  return Number.isNaN(d.getTime())?'Дата неизвестна':d.toLocaleString('ru-RU',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'})+' МСК';
}
const terms:Record<string,string>={TRUCK:'Тягач',TRAILER:'Прицеп',TRUCK_PORT:'Диагностический разъём тягача',TRAILER_FRONT:'Передний разъём прицепа',TRAILER_SIDE:'Боковой разъём прицепа',TRAILER_DIRECT:'Прямое подключение к блоку',TRUCK_UNKNOWN:'Путь тягача неизвестен',TRAILER_UNKNOWN:'Путь прицепа неизвестен',UNKNOWN:'Не определён',TRAKSOS:'TrakSOS',AUTOCOM:'Autocom'};
export function researchTerm(value:string):string {return terms[value]??value??'Не определён';}
