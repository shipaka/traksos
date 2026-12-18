type Placement={
 brand:string;series:string;system:string;block:string;subtype:string;channel:string;
 yearFrom?:number;yearTo?:number;ref:{id:string;version:string};
};

// A single reference can have several exact series. Count its identity once
// per branch, using only titles the current audience actually received.
export function folderSelection<T extends Placement>(placements:readonly T[],kinds:ReadonlyMap<string,string>,
 titles:ReadonlyMap<string,string>,path:readonly string[],year:number|null,invalid:boolean){
 const children=new Map<string,Set<string>>();
 const selected=new Map<string,T&{title:string}>();
 const uncertain=new Set<string>();
 const matched=new Set<string>();
 if(!invalid)for(const p of placements){
  const key=p.ref.id+'/'+p.ref.version;
  const title=titles.get(key),kind=kinds.get(p.brand);
  if(!kind||title===undefined)continue;
  const route=[kind,p.brand,p.series,p.system,p.block,p.subtype,p.channel];
  if(!path.every((id,index)=>route[index]===id))continue;
  if(year!==null){
   if((p.yearFrom!==undefined&&year<p.yearFrom)||(p.yearTo!==undefined&&year>p.yearTo))continue;
   if(p.yearFrom===undefined||p.yearTo===undefined){uncertain.add(key);continue;}
  }
  matched.add(key);
  const next=route[path.length];
  if(next){
   let group=children.get(next);
   if(!group){group=new Set();children.set(next,group)}
   group.add(key);
  }else selected.set(key,{...p,title});
 }
 for(const key of matched)uncertain.delete(key);
 return {total:matched.size,uncertain:uncertain.size,rows:[...selected.values()],count:(id:string)=>children.get(id)?.size??0};
}
