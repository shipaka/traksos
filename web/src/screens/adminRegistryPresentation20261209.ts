const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const natural=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
export function registryFilterKey(filters:Record<string,string>):string{
  return JSON.stringify(Object.entries(filters).map(([k,v])=>[k,v.trim()]).filter(([,v])=>v).sort(([a],[b])=>a.localeCompare(b)));
}
export function registryDateError(from:string,to:string):string{return from&&to&&from>to?'Дата начала не может быть позже даты окончания.':'';}
export function registryTags(raw:string):{tags:string[];error:string}{
  const seen=new Set<string>();
  const tags=raw.split(',').map(x=>x.trim()).filter(x=>{
    const key=x.toLocaleLowerCase('ru-RU');
    if(!key||seen.has(key))return false;
    seen.add(key);return true;
  });
  return {tags,error:tags.length>12?'Допускается не более 12 уникальных тегов.':tags.some(x=>x.length>40)?'Каждый тег должен быть не длиннее 40 символов.':''};
}
export function validRegistryPage(value:unknown,page:number,pageSize:number):boolean{
  return object(value)&&value.page===page&&value.pageSize===pageSize&&natural(value.total)&&Array.isArray(value.items)&&value.items.length<=pageSize&&value.items.every(x=>object(x)&&typeof x.id==='string'&&x.id.length>0)&&new Set(value.items.map(x=>x.id)).size===value.items.length;
}
export function validRegistryExport(value:unknown):boolean{
  return object(value)&&typeof value.csv==='string'&&value.csv.startsWith('\uFEFF')&&natural(value.count)&&natural(value.total)&&value.count===Math.min(value.total,5000)&&value.truncated===(value.total>5000);
}
