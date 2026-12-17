export const technicalTextLimits={connectorType:120,standard:100,mounting:200,matingConnector:150,notes:500} as const;
export type TechnicalForm={
 voltages:string;contactCount:string;connection:string;side:string;
 lengthMm:string;widthMm:string;heightMm:string;mountingPitchMm:string;
 includedItems:string;excludedItems:string;
 connectorType:string;standard:string;mounting:string;matingConnector:string;notes:string;
 sourceNote:string;
};
export function technicalDraft(attributes:Record<string,unknown>|null,sourceNote:string|null):TechnicalForm{
 const a=attributes??{};
 const str=(key:string)=>typeof a[key]==='number'||typeof a[key]==='string'?String(a[key]):'';
 const list=(key:string,separator:string)=>Array.isArray(a[key])?(a[key] as unknown[]).join(separator):'';
 return {voltages:list('voltages','; '),contactCount:str('contactCount'),connection:str('connection'),side:str('side'),
 lengthMm:str('lengthMm'),widthMm:str('widthMm'),heightMm:str('heightMm'),mountingPitchMm:str('mountingPitchMm'),
 includedItems:list('includedItems','\n'),excludedItems:list('excludedItems','\n'),
 connectorType:str('connectorType'),standard:str('standard'),mounting:str('mounting'),matingConnector:str('matingConnector'),notes:str('notes'),sourceNote:sourceNote??''};
}
export function serializeTechnicalDraft(form:TechnicalForm,clear=false):{attributes:Record<string,unknown>|null;sourceNote:string}{
 const sourceNote=form.sourceNote.trim();
 if(sourceNote.length<3||sourceNote.length>500)throw new Error('Укажите источник или причину отзыва (3–500 символов)');
 if(clear)return {attributes:null,sourceNote};
 const result:Record<string,unknown>={};
 const number=(s:string,label:string,max:number,integer=false)=>{
  const raw=s.trim().replace(',','.');
  if(!/^\d+(?:\.\d+)?$/.test(raw))throw new Error(label+': укажите положительное число');
  const n=Number(raw);
  if(!Number.isFinite(n)||n<=0||n>max||(integer&&!Number.isInteger(n)))throw new Error(label+': недопустимое значение');
  return n;
 };
 if(form.voltages.trim()){
  const values=form.voltages.split(';').map(s=>number(s,'Напряжение',1000));
  if(values.length>8||new Set(values).size!==values.length)throw new Error('Напряжения: до 8 разных значений');
  result.voltages=values;
 }
 if(form.contactCount.trim())result.contactCount=number(form.contactCount,'Контакты',256,true);
 for(const key of ['lengthMm','widthMm','heightMm','mountingPitchMm'] as const)if(form[key].trim())result[key]=number(form[key],'Размер, мм',100000);
 if(form.connection){if(!['connector','bare_wires','screw_terminals','other'].includes(form.connection))throw new Error('Недопустимый способ подключения');result.connection=form.connection;}
 if(form.side){if(!['left','right','both','center','not_applicable'].includes(form.side))throw new Error('Недопустимая сторона');result.side=form.side;}
 for(const key of Object.keys(technicalTextLimits) as (keyof typeof technicalTextLimits)[]){
  const value=form[key].trim();
  if(value.length>technicalTextLimits[key])throw new Error('Слишком длинное текстовое поле: '+key);
  if(value)result[key]=value;
 }
 const list=(raw:string)=>raw.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
 const included=list(form.includedItems),excluded=list(form.excludedItems);
 for(const items of [included,excluded])if(items.length>20||items.some(x=>x.length>100))throw new Error('Комплектность: до 20 строк, до 100 символов каждая');
 const includedKeys=new Set(included.map(x=>x.toLowerCase()));
 if(excluded.some(x=>includedKeys.has(x.toLowerCase())))throw new Error('Деталь не может одновременно входить и не входить в комплект');
 if(included.length)result.includedItems=included;
 if(excluded.length)result.excludedItems=excluded;
 if(!Object.keys(result).length)throw new Error('Укажите хотя бы одну известную характеристику');
 return {attributes:result,sourceNote};
}
