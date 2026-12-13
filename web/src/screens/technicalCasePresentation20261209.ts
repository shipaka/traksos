export function caseSearchTerm(term:string):string{return term.trim().slice(0,80);}
export function caseIdentityLabel(item:{code?:string;ecu?:string;production_year?:number|null}):string{
  return [item.code?'Код '+item.code:'',item.ecu?'Блок '+item.ecu:'',item.production_year?String(item.production_year)+' г.':''].filter(Boolean).join(' · ')||'Неисправность';
}
export function caseFormErrors(make:string,year:string):{make:string;year:string}{
  return {make:make.normalize('NFKC').replace(/[\u200B-\u200D\u2060\uFEFF]/g,'').trim()?'':'Укажите марку.',
    year:!year||(/^\d{4}$/.test(year)&&Number(year)>=1980&&Number(year)<=2100)?'':'Год — от 1980 до 2100.'};
}
export function caseSubmissionReceipt(value:unknown):value is {id:string;reviewState:'pending';published:false}{
  if(!value||typeof value!=='object')return false;
  const r=value as Record<string,unknown>;
  return typeof r.id==='string'&&/^[1-9]\d{0,18}$/.test(r.id)&&r.reviewState==='pending'&&r.published===false;
}
export function caseReviewReceipt(value:unknown,id:string,approve:boolean):boolean{
  if(!value||typeof value!=='object')return false;
  const r=value as Record<string,unknown>;
  return r.id===id&&r.review_state===(approve?'approved':'rejected');
}

export function caseMoscowTime(value:string):string|null{
  const time=typeof value==='string'&&/(Z|[+-]\d{2}:\d{2})$/i.test(value)?Date.parse(value):NaN;
  return Number.isFinite(time)?new Date(time).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК':null;
}
