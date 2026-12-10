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

/** Match the displayed text, or an exact publication identifier with optional whitespace. */
export function catalogTextMatches(query:string,text:string,makeAliasMatches:boolean):boolean{
 const q=query.trim().toLowerCase();
 if(!q||makeAliasMatches)return true;
 const id=/^([a-z]{2,12})\s*(\d{3,12})$/i.exec(q);
 if(!id)return text.toLowerCase().includes(q);
 return new RegExp('(?:^|[^a-z0-9])'+id[1]+'\\s*'+id[2]+'(?:$|[^a-z0-9])','i').test(text);
}
/** Keep invalid manual values intact rather than changing the code being requested. */
export function spnFmiInputHint(spn:string,fmi:string):string{
 if(!spn&&!fmi)return 'Введите SPN 0–524287 и FMI 0–31.';
 if(!/^\d{1,6}$/.test(spn)||Number(spn)>524287)return 'SPN: от 1 до 6 цифр, значение 0–524287.';
 if(!/^\d{1,2}$/.test(fmi)||Number(fmi)>31)return 'FMI: от 1 до 2 цифр, значение 0–31.';
 return '';
}

export function changeTechModel(scope:TechScope,model:string):TechScope{
 const key=(s:string)=>s.toLowerCase().replace(/[^a-zа-яё0-9]+/gi,'');
 return {...scope,model,year:key(scope.model)===key(model)?scope.year:''};
}
export function isBrandOnlyMaterial(model:string,models:string[]):boolean{
 return !!model.trim()&&models.length===0;
}
