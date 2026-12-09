type TemplateDraft={title:string;unit:string;quantityMilli:number;referenceUnitPriceKopecks:number|null};
export function sameTemplateDraft(a:TemplateDraft,b:TemplateDraft):boolean{
  return a.title===b.title&&a.unit===b.unit&&a.quantityMilli===b.quantityMilli&&a.referenceUnitPriceKopecks===b.referenceUnitPriceKopecks;
}
export function templateMatches(a:{title:string;unit:string},query:string):boolean{
  const q=query.trim().toLocaleLowerCase('ru-RU');return !q||(a.title+' '+a.unit).toLocaleLowerCase('ru-RU').includes(q);
}
export function templateQuantityValid(raw:string):boolean{
  const value=raw.trim().replace(',','.');
  if(!/^\d+(?:\.\d{1,3})?$/.test(value)||value.length>18)return false;
  const [whole,fraction='']=value.split('.');
  const milli=Number(whole)*1000+Number(fraction.padEnd(3,'0'));
  return Number.isSafeInteger(milli)&&milli>=1&&milli<=1000000;
}
export function templateTime(value:string):string{
  return new Date(value).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
}
