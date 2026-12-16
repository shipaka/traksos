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
export function validTechSpn(spn:string){return /^[0-9]{1,6}$/.test(spn)&&Number(spn)<=524287;}
export function validTechFmi(fmi:string){return /^[0-9]{1,2}$/.test(fmi)&&Number(fmi)<=31;}
export function exactSpnFmi(spn:string,fmi:string):string{
 return validTechSpn(spn)&&validTechFmi(fmi)?String(Number(spn))+':'+String(Number(fmi)):'';
}
export function techSearchHint(filter:boolean,make:string,model:string,validYear:boolean,code:string):string{
 if(filter&&!make.trim())return 'Укажите марку техники или отключите поиск по модели.';
 if(filter&&!model.trim())return 'Укажите модель техники или выполните общий поиск по точному коду.';
 if(filter&&!validYear)return 'Укажите четырёхзначный год от 1900 до 2100.';
 if(!filter&&!code.trim())return 'Введите точный код ошибки.';
 return '';
}

export type MaterialDiagnosticKey={ecu:'A12b'|'A14'|'A13'|'A5'|'A11'|'A16'|'A17'|'A3';code:string};
const materialEcuAliases={a3:'A3',cpc:'A3',a12b:'A12b',hvac:'A12b',a14:'A14',iac:'A14',a13:'A13',ith:'A13',a5:'A5',tcm:'A5',a11:'A11',rcm:'A11',a16:'A16',a17:'A17'} as const;

const stripCatalogModel=(value:string)=>value.toLowerCase().replace(/[^a-zа-яё0-9]+/gi,'');
const isMazCatalogMake=(make:string|null|undefined)=>['маз','maz'].includes(stripCatalogModel(make??''));
function maz5440Index(value:string):string|null{
 // Only known visually equivalent letters in this manufacturer's 5440 index.
 // Retain every suffix group; a partial index is never implicit compatibility.
 const normalized=value.normalize('NFKC').trim().toLowerCase().replace(/[‐‑‒–—−]/g,'-');
 const match=/^(?:(?:маз|maz)[\s-]+)?(5440)\s*([bcвс])\s*(\d)((?:\s*-\s*\d{3,4}){0,2})$/.exec(normalized);
 if(!match)return null;
 const series=match[2]==='c'||match[2]==='с'?'с':'в';
 return match[1]+series+match[3]+match[4].replace(/\s/g,'');
}
export function catalogModelMatches(make:string|null|undefined,listed:string,entered:string):boolean{
 if(isMazCatalogMake(make)){
  const a=maz5440Index(listed),b=maz5440Index(entered);
  if(a||b)return a!==null&&a===b;
 }
 return stripCatalogModel(listed)===stripCatalogModel(entered);
}

export function materialSearchMatches(query:string,material:{
 title:string;system:string;source:string;models:readonly string[];vehicleMake?:string|null;componentMake?:string|null;
 materialDiagnosticKey?:MaterialDiagnosticKey;
 catalogLiteralCode?:string;
 catalogSearchAliases?:readonly string[];
 catalogDesignation?:{keys:readonly string[]};
}):boolean{
 // Keep a Ford maintenance position separate from a free-text DTC or a prefix.
 const exact=/^(?:(?<qualifier>(?:ford(?:[\s-]+trucks)?|форд(?:[\s-]+тракс)?)(?:[\s-]+f\s*-?\s*line)?|f\s*-?\s*line)[\s:·/]+)?([frj])\s*-?\s*([0-9]{1,3})$/i
  .exec(query.trim().replace(/[‐‑‒–—−]/g,'-'));
 if(exact&&material.catalogDesignation){
  if(exact.groups?.qualifier&&(!/^ford trucks$/i.test(material.vehicleMake??'')||!material.models.some(m=>/^f-line$/i.test(m))))return false;
  return material.catalogDesignation.keys.includes(exact[2].toUpperCase()+exact[3]);
 }
 if(isMazCatalogMake(material.vehicleMake)&&maz5440Index(query)){
  return material.models.some(model=>catalogModelMatches(material.vehicleMake,model,query));
 }
 const normalize=(text:string)=>text.trim().toLowerCase().replace(/[‐‑‒–—−]/g,'-').replace(/\s+/g,' ');
 const normalized=normalize(query);
 const tokens=normalized.split(/[ :/·-]+/);
 const readEcu=(token:string)=>Object.prototype.hasOwnProperty.call(materialEcuAliases,token)?materialEcuAliases[token as keyof typeof materialEcuAliases]:null;
 const codes=tokens.filter(token=>/^[0-9a-f]{6}$/.test(token));
 const selectors=tokens.filter(token=>!/^[0-9a-f]{6}$/.test(token)).map(readEcu);
 if(codes.length===1&&selectors.length>0&&selectors.every(ecu=>ecu!==null)){
  // A5/TCM is one controller. A5/A11 is ambiguous, not a match in prose.
  const ecu=selectors[0];
  const key=material.materialDiagnosticKey;
  return selectors.every(alias=>alias===ecu)&&key?.ecu===ecu&&key.code===codes[0].toUpperCase();
 }
 // Printed codes are exact on catalog rows that explicitly declare one.
 // Do not change text search for legacy documents or diagnostic code matching.
 if(material.catalogLiteralCode&&isMazCatalogMake(material.vehicleMake)){
  const position=/^([fkкxх])\s*-?\s*([0-9]{1,3})$/.exec(normalized);
  if(position){
   const letter=position[1]==='к'?'K':position[1]==='х'?'X':position[1].toUpperCase();
   return material.catalogLiteralCode===letter+position[2];
  }
 }
 if(material.catalogLiteralCode&&!isMazCatalogMake(material.vehicleMake)){
  const literal=/^(?:(?<qualifier>(?:(?:volvo|вольво)\s+)?fh\s*(?:4|\(\s*4\s*\)))\s+)?([a-z]{1,2})\s*([0-9]{1,3})(?:\s*([a-z]))?$/.exec(normalized);
  if(literal&&(literal.groups?.qualifier||literal[2]!=='fh')){
   if(literal.groups?.qualifier&&(!/^volvo$/i.test(material.vehicleMake??'')||
    !material.models.some(m=>/^(?:volvo\s+)?fh\s*(?:4|\(\s*4\s*\))$/i.test(m))))return false;
   if(literal[4]&&!/^volvo$/i.test(material.vehicleMake??''))return false;
   return material.catalogLiteralCode===literal[2].toUpperCase()+literal[3]+(literal[4]??'').toUpperCase();
  }
 }
 // Checked per-card labels only; never index all notes or infer component compatibility.
 if(normalized&&material.catalogSearchAliases?.some(alias=>normalize(alias)===normalized))return true;
 return normalize([material.title,material.system,material.source,...material.models,material.vehicleMake,material.componentMake].filter(Boolean).join(' ')).includes(normalized);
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
