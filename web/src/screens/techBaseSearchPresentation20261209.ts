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

export function materialSearchMatches(query:string,material:{
 title:string;system:string;source:string;models:readonly string[];vehicleMake?:string|null;componentMake?:string|null;
 catalogDesignation?:{keys:readonly string[]};
}):boolean{
 const exact=/^([FRJ])\s*[-‐‑‒–—−]?\s*([0-9]{1,3})$/i.exec(query.trim());
 if(exact&&material.catalogDesignation)return material.catalogDesignation.keys.includes(exact[1].toUpperCase()+exact[2]);
 const normalize=(text:string)=>text.trim().toLowerCase().replace(/[‐‑‒–—−]/g,'-').replace(/\s+/g,' ');
 return normalize([material.title,material.system,material.source,...material.models,material.vehicleMake,material.componentMake].filter(Boolean).join(' ')).includes(normalize(query));
}

// A model match alone is not a match for the selected system. Keep every
// published association, but never turn an absent group/system into a match.
export function dtcAssociationPrefix(vehicleFiltered:boolean,vehicleMatches:boolean,associationSystem:string,
 groupSelected:boolean,selectedSystem:string|null|undefined):string{
 if(vehicleFiltered&&!vehicleMatches)return 'Другая применимость: ';
 if(!groupSelected)return vehicleFiltered?'Совпадает с условиями: ':'';
 const model=vehicleFiltered?'Совпадает с моделью; ':'';
 if(selectedSystem===undefined)return model+'выбранная группа недоступна: ';
 if(!associationSystem.trim()||selectedSystem===null)return model+'система не подтверждена: ';
 if(associationSystem.trim()!==selectedSystem.trim())return model+'другая система: ';
 return vehicleFiltered?'Совпадает с моделью и выбранной системой: ':'Выбранная система: ';
}
