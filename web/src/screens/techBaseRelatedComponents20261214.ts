import {materialSearchMatches} from './techBaseSearchPresentation20261209.ts';

type ComponentSearchRecord={
  id:string; kind:string; audience:string; applicability:string; vehicleMake:string|null; componentMake:string|null;
  title:string; system:string; source:string; models:readonly string[]; type:string;
  relatedTruckMakes?:readonly string[];
};
type Scope={kind:string;make:string;documentType:string;system:string;query:string};

// A separate discovery result, never a confirmed match to the selected model/year.
export function relatedTruckComponents<T extends ComponentSearchRecord>(
  documents:readonly T[],scope:Scope,makeKey:(name:string)=>string
):T[]{
  if(!scope.make.trim()||!['all','truck'].includes(scope.kind))return [];
  const selected=makeKey(scope.make);
  if(!selected)return [];
  const seen=new Set<string>();
  return documents.filter(d=>{
    if(d.audience!=='master'||d.kind!=='component'||d.vehicleMake!==null||
      d.applicability!=='component'||!Array.isArray(d.relatedTruckMakes)||
      !d.relatedTruckMakes.some(m=>typeof m==='string'&&makeKey(m)===selected)||
      (scope.documentType&&d.type!==scope.documentType)||
      (scope.system&&d.system!==scope.system)||!materialSearchMatches(scope.query,d)||
      seen.has(d.id))return false;
    seen.add(d.id);
    return true;
  });
}
