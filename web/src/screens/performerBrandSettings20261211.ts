// UI-only comparison: object key order and selection order do not imply a change.
function canonical(value:unknown):unknown {
  if(Array.isArray(value))return value.every(item=>typeof item==='string')?[...value].sort():value.map(canonical);
  if(value!==null&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canonical(v)]));
  return value;
}
export function sameSettingsDraft(a:unknown,b:unknown):boolean {
  return JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
}
export function partitionBrands(available:readonly string[], saved:Readonly<Record<string,string>>) {
  const selected=available.filter(brand=>Object.prototype.hasOwnProperty.call(saved,brand));
  const known=new Set(available);
  return {selected,legacy:Object.keys(saved).filter(brand=>!known.has(brand))};
}
export function filterBrandNames(available:readonly string[], query:string):string[] {
  const term=query.trim().toLocaleLowerCase('ru-RU');
  return available.filter(brand=>brand.toLocaleLowerCase('ru-RU').includes(term));
}
export function changeBrandSelection(current:Readonly<Record<string,string>>, remembered:Map<string,string>, brand:string, selected:boolean):Record<string,string> {
  const next={...current};
  if(selected){
    if(!Object.prototype.hasOwnProperty.call(next,brand))Object.defineProperty(next,brand,{value:remembered.get(brand)??'good',enumerable:true,writable:true,configurable:true});
  }else if(Object.prototype.hasOwnProperty.call(next,brand)){
    remembered.set(brand,next[brand]);
    delete next[brand];
  }
  return next;
}

// undefined leaves a saved value untouched; an intentionally emptied field clears it.
export function optionalNumericReset(value:unknown):number|null|undefined {
  if(value==='')return null;
  if(value==null)return undefined;
  return Number(value);
}
