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

export const normalize = (s:string) => s.toLowerCase().replace(/[^a-zа-яё0-9]+/gi,'');
const MAKE_ALIASES:Record<string,string> = {
  скания:'scania',сканиа:'scania',вольво:'volvo',мерседес:'mercedesbenz',
  мерседесбенц:'mercedesbenz',даф:'daf',ман:'man',рено:'renault',
  ивеко:'iveco',камаз:'kamaz',маз:'maz',
};
export const makeKey=(s:string)=>MAKE_ALIASES[normalize(s)]||normalize(s);
export function catalogTextMatches(query:string,doc:{title:string;system:string;source:string;models:string[];vehicleMake:string|null;componentMake:string|null;warning:string}):boolean{
 const q=query.trim().toLowerCase();
 if(!q)return true;
 const fields=[doc.title,doc.system,doc.source,...doc.models,doc.vehicleMake??'',doc.componentMake??'',doc.warning];
 if(fields.join(' ').toLowerCase().includes(q))return true;
 if((doc.vehicleMake||doc.componentMake)&&makeKey(q)===makeKey(doc.vehicleMake||doc.componentMake||''))return true;
 // Only publication-like identifiers get whitespace normalization; not arbitrary technical text.
 return /^[a-z]{2,}\s*\d{2,}[a-z0-9-]*$/i.test(q)&&fields.some(v=>normalize(v).includes(normalize(q)));
}
export function changeTechModel(scope:TechScope,model:string):TechScope{
 return {...scope,model,year:normalize(scope.model)===normalize(model)?scope.year:''};
}
export function isBrandOnlyMaterial(model:string,models:string[]):boolean{
 return !!model.trim()&&models.length===0;
}
