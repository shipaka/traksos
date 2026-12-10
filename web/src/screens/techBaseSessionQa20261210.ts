export type TechPageDraft={view:'materials'|'codes';vehicleId:string;kind:'all'|'truck'|'trailer'|'component';make:string;model:string;year:string;system:string;documentType:string;query:string};
export type DtcPageDraft={code:string;mode:'exact'|'spn';spn:string;fmi:string;filter:boolean;generation:string;variant:string;scopeKey:string;submitted:boolean};
export function techStorageKey(owner:string,audience:string,routeVehicle:string,part:string){
 return 'traksos.techbase.v1:'+JSON.stringify([owner,audience,routeVehicle,part]);
}
export function readTechDraft<T>(key:string,validate:(v:any)=>v is T):T|null{
 try{const raw=sessionStorage.getItem(key);if(!raw)return null;const v=JSON.parse(raw);return validate(v)?v:null;}catch{return null;}
}
export function saveTechDraft(key:string,value:unknown){try{sessionStorage.setItem(key,JSON.stringify(value));}catch{/* optional tab-local storage */}}
export function clearTechDrafts(){try{for(let i=sessionStorage.length-1;i>=0;i--){const key=sessionStorage.key(i);if(key?.startsWith('traksos.techbase.v1:'))sessionStorage.removeItem(key);}}catch{/* optional tab-local storage */}}
const str=(v:unknown,max=120)=>typeof v==='string'&&v.length<=max;
export function validTechPage(v:any):v is TechPageDraft{
 return !!v&&['materials','codes'].includes(v.view)&&['all','truck','trailer','component'].includes(v.kind)&&
 ['vehicleId','make','model','system','documentType','query'].every(k=>str(v[k],k==='query'?500:120))&&str(v.year,4);
}
export function validDtcPage(v:any):v is DtcPageDraft{
 return !!v&&['exact','spn'].includes(v.mode)&&str(v.code)&&str(v.spn,6)&&str(v.fmi,2)&&str(v.generation)&&str(v.variant)&&str(v.scopeKey,600)&&typeof v.filter==='boolean'&&typeof v.submitted==='boolean';
}
export function actrosFamilyHint(make:string,model:string):boolean{
 return make==='mercedesbenz'&&/^actros\s*(?:mp\s*[1-5]|[1-5])$/i.test(model.trim());
}
export function techDocTypeMatches(id:string,actual:string,selected:string):boolean{
 return !selected||actual===selected||id==='zf-ebs31'&&selected==='service';
}
export function boundaryYear(id:string,year:number|null):boolean{return id==='renault-driver-new'&&year===2021;}
