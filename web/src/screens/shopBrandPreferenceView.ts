type Obj=Record<string,unknown>;
const obj=(v:unknown):v is Obj=>typeof v==='object'&&v!==null&&!Array.isArray(v);
const keys=(v:Obj,k:readonly string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.prototype.hasOwnProperty.call(v,x));
const int=(v:unknown,min:number,max:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min&&v<=max;
const label=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=80&&v===v.trim()&&!/[\p{C}]/u.test(v);
const labels=(v:unknown,max:number):v is string[]=>Array.isArray(v)&&v.length<=max&&v.every(label)&&new Set(v).size===v.length;
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const text=(v:unknown,max=400):v is string=>typeof v==='string'&&v.length<=max;
const optional=(v:unknown,max=400):v is string|null=>v===null||text(v,max);
export type Preference={category:string;version:number;brands:string[]};
export type SaveCommand={category:string;expectedVersion:number;requestId:string;brands:string[]};
export type BrowseCommand={category:string;preferenceVersion:number;productPage:number;referencePage:number};
export function readPreference(v:unknown,category:string):Preference|null{
  if(!obj(v)||!keys(v,['category','version','brands'])||v.category!==category||
    !int(v.version,0,2147483647)||!labels(v.brands,12)||(v.version===0&&v.brands.length!==0))return null;
  return {category,version:v.version,brands:[...v.brands]};
}
export function readSave(v:unknown,cmd:SaveCommand):Preference|null{
  if(!obj(v)||!keys(v,['applied','current']))return null;
  const applied=readPreference(v.applied,cmd.category),current=readPreference(v.current,cmd.category);
  if(!applied||!current||applied.version!==cmd.expectedVersion+1||
    applied.brands.length!==cmd.brands.length||applied.brands.some((b,i)=>b!==cmd.brands[i])||
    current.version<applied.version||
    (current.version===applied.version&&JSON.stringify(current.brands)!==JSON.stringify(applied.brands)))return null;
  return current;
}
export type PreferenceReceipt={status:'unresolved'}|{status:'confirmed';current:Preference};
export function readPreferenceReceipt(v:unknown,cmd:SaveCommand):PreferenceReceipt|null{
  if(!obj(v))return null;
  if(v.status==='unresolved'&&keys(v,['status']))return {status:'unresolved'};
  if(v.status!=='confirmed'||!keys(v,['status','applied','current']))return null;
  const current=readSave({applied:v.applied,current:v.current},cmd);
  return current?{status:'confirmed',current}:null;
}
export type PreferenceHistory={category:string;beforeVersion:number|null;revisions:(Preference&{createdAt:string})[];nextBeforeVersion:number|null};
export function readPreferenceHistory(v:unknown,category:string,beforeVersion:number|null):PreferenceHistory|null{
  if(!obj(v)||!keys(v,['category','beforeVersion','revisions','nextBeforeVersion'])||
    v.category!==category||v.beforeVersion!==beforeVersion||
    !Array.isArray(v.revisions)||v.revisions.length>20)return null;
  const revisions:PreferenceHistory['revisions']=[];
  let previous=beforeVersion??2147483648;
  for(const raw of v.revisions){
    if(!obj(raw)||!keys(raw,['category','version','brands','createdAt'])||typeof raw.createdAt!=='string')return null;
    const item=readPreference({category:raw.category,version:raw.version,brands:raw.brands},category);
    const date=new Date(raw.createdAt);
    if(!item||item.version===0||item.version>=previous||!Number.isFinite(date.getTime())||
      date.toISOString()!==raw.createdAt)return null;
    revisions.push({...item,createdAt:raw.createdAt});previous=item.version;
  }
  if(v.nextBeforeVersion!==null&&
    (revisions.length!==20||previous<=1||v.nextBeforeVersion!==previous))return null;
  return {category,beforeVersion,revisions,nextBeforeVersion:v.nextBeforeVersion as number|null};
}
export function readChoices(v:unknown,category:string,page:number){
  if(!obj(v)||!keys(v,['category','page','labels','nextPage','capped'])||v.category!==category||v.page!==page||
    !labels(v.labels,50)||typeof v.capped!=='boolean'||(v.capped&&(page!==1000||v.nextPage!==null))||
    (v.nextPage!==null&&(page>=1000||v.nextPage!==page+1)))return null;
  return {labels:[...v.labels],nextPage:v.nextPage as number|null,capped:v.capped};
}
export type Product={id:string;name:string;brand:string|null;article:string|null;spec:string|null;price:number;inStock:boolean;leadDays:number};
export type Reference={id:string;name:string;brand:string;article:string};
function product(v:unknown,category:string):Product|null{
  if(!obj(v)||!keys(v,['id','category','categoryName','name','spec','description','price','stock','inStock','leadDays','isKit','active','sort','hasPhoto','photoVersion','brand','article','searchTerms'])||
    !uuid(v.id)||v.category!==category||!text(v.categoryName)||!text(v.name,120)||!optional(v.spec,200)||
    !optional(v.description,3000)||!int(v.price,0,2147483647)||!(v.stock===null||int(v.stock,0,2147483647))||
    v.inStock!==(typeof v.stock==='number'&&v.stock>0)||!int(v.leadDays,0,2147483647)||
    v.isKit!==false||v.active!==true||!int(v.sort,-2147483648,2147483647)||
    typeof v.hasPhoto!=='boolean'||!int(v.photoVersion,0,Number.MAX_SAFE_INTEGER)||!optional(v.brand,80)||
    !optional(v.article,100)||!optional(v.searchTerms,400))return null;
  return {id:v.id,name:v.name,brand:v.brand,article:v.article,spec:v.spec,price:v.price,inStock:v.inStock as boolean,leadDays:v.leadDays};
}
function reference(v:unknown,category:string):Reference|null{
  if(!obj(v)||!keys(v,['id','brand','article','name','category'])||!uuid(v.id)||v.category!==category||
    !text(v.name,120)||!text(v.brand,80)||!text(v.article,100))return null;
  return {id:v.id,name:v.name,brand:v.brand,article:v.article};
}
function page<T extends {id:string}>(v:unknown,expected:number,decode:(x:unknown)=>T|null,referencePage:boolean){
  if(!obj(v)||!keys(v,referencePage?['enabled','items','total','page','limit']:['items','total','page','limit'])||
    (referencePage&&v.enabled!==true)||v.page!==expected||v.limit!==24||!int(v.total,0,2147483647)||
    !Array.isArray(v.items)||v.items.length!==Math.min(24,Math.max(0,v.total-expected*24)))return null;
  const items:T[]=[];
  for(const raw of v.items){const x=decode(raw);if(!x||items.some(y=>y.id===x.id))return null;items.push(x);}
  return {items,total:v.total,page:expected,limit:24};
}
export function readBrowse(v:unknown,cmd:BrowseCommand){
  if(!obj(v)||!keys(v,['category','preferenceVersion','products','references'])||
    v.category!==cmd.category||v.preferenceVersion!==cmd.preferenceVersion)return null;
  const products=page(v.products,cmd.productPage,x=>product(x,cmd.category),false);
  const references=page(v.references,cmd.referencePage,x=>reference(x,cmd.category),true);
  return products&&references?{products,references}:null;
}
export function moveBrand(brands:readonly string[],index:number,direction:-1|1){
  const next=[...brands],to=index+direction;
  if(index>=0&&index<next.length&&to>=0&&to<next.length)[next[index],next[to]]=[next[to],next[index]];
  return next;
}
export function newPreferenceRequestId(){
  const b=crypto.getRandomValues(new Uint8Array(16));
  b[6]=(b[6]&15)|64;b[8]=(b[8]&63)|128;
  const s=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
  return s.slice(0,8)+'-'+s.slice(8,12)+'-'+s.slice(12,16)+'-'+s.slice(16,20)+'-'+s.slice(20);
}
