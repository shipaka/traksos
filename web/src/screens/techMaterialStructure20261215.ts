export type TechMaterialStructure={
  version:string;
  block:{id:string;label:string};
  component:{id:string;label:string};
  coverage:{location:'confirmed'|'unconfirmed';diagram:'functional'|'physical';parameters:'unconfirmed'};
};
const idPattern=/^[a-z0-9][a-z0-9-]{0,80}$/;
const versionPattern=/^r[1-9][0-9]{0,5}$/;
function validNode(x:unknown):x is TechMaterialStructure['block']{
  if(!x||typeof x!=='object')return false;
  const n=x as TechMaterialStructure['block'];
  return typeof n.id==='string'&&idPattern.test(n.id)&&typeof n.label==='string'&&n.label.trim().length>0
    &&n.label.length<=100&&!/[\x00-\x1f\x7f]/.test(n.label);
}
export function readMaterialStructure(value:unknown,version:unknown):TechMaterialStructure|null{
  if(!value||typeof value!=='object'||typeof version!=='string'||!versionPattern.test(version))return null;
  const s=value as TechMaterialStructure;
  return s.version===version&&validNode(s.block)&&validNode(s.component)&&
    (s.coverage?.location==='confirmed'||s.coverage?.location==='unconfirmed')&&
    (s.coverage.diagram==='functional'||s.coverage.diagram==='physical')&&s.coverage.parameters==='unconfirmed'?s:null;
}
