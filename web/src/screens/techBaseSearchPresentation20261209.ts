// UI-only presentation rules. Never infer protocol, eligibility or a confirmed year.
export type TechKind='truck'|'trailer'|'component';
export type TechScope={kind:TechKind;make:string;model:string;year:string};
export function clearTechScope(scope:TechScope,kind:TechKind):TechScope{
 return scope.kind===kind?scope:{kind,make:'',model:'',year:''};
}
export function catalogYearGroup(year:number|null,from?:number|null,to?:number|null):'confirmed'|'unknown'|'outside'{
 if(!year)return 'confirmed';
 if((from!=null&&year<from)||(to!=null&&year>to))return 'outside';
 return from==null||to==null?'unknown':'confirmed';
}
export function exactSpnFmi(spn:string,fmi:string):string{
 if(!/^\d{1,6}$/.test(spn)||!/^\d{1,2}$/.test(fmi))return '';
 const s=Number(spn),f=Number(fmi);
 return s<=524287&&f<=31?String(s)+':'+String(f):'';
}
export function techSearchHint(filter:boolean,make:string,model:string,validYear:boolean,code:string):string{
 if(filter&&!make.trim())return 'Укажите марку техники или отключите поиск по модели.';
 if(filter&&!model.trim())return 'Укажите модель техники или выполните общий поиск по точному коду.';
 if(filter&&!validYear)return 'Укажите четырёхзначный год от 1900 до 2100.';
 if(!filter&&!code.trim())return 'Введите точный код ошибки.';
 return '';
}
