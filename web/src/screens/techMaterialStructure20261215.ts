export type TechMaterialStructure={
  version:string;
  block:{id:string;label:string};
  component:{id:string;label:string};
  coverage:{location:'confirmed'|'unconfirmed';diagram:'functional'|'physical';parameters:'confirmed'|'unconfirmed'};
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
    (s.coverage.diagram==='functional'||s.coverage.diagram==='physical')&&(s.coverage.parameters==='unconfirmed'||s.coverage.parameters==='confirmed')?s:null;
}

export type MaterialParameter={label:string;value:string;unit:string;condition:string};
export function readMaterialParameters(value:unknown,version:string):readonly MaterialParameter[]{
  if(!value||typeof value!=='object'||!versionPattern.test(version))return [];
  const group=value as {version?:unknown;rows?:unknown};
  if(group.version!==version||!Array.isArray(group.rows)||!group.rows.length||group.rows.length>24)return [];
  const text=(x:unknown,max:number):x is string=>typeof x==='string'&&x.trim().length>0
    &&x.length<=max&&!/[\x00-\x1f\x7f]/.test(x);
  if(!group.rows.every(r=>r&&typeof r==='object'&&text(r.label,100)&&text(r.value,60)
    &&text(r.unit,32)&&text(r.condition,300)))return [];
  return group.rows;
}

export type MaterialPneumaticPort={port:string;purpose:string};
export function readMaterialPneumaticPorts(value:unknown,version:string):readonly MaterialPneumaticPort[]{
  if(!value||typeof value!=='object'||!versionPattern.test(version))return [];
  const group=value as {version?:unknown;rows?:unknown};
  if(group.version!==version||!Array.isArray(group.rows)||!group.rows.length||group.rows.length>24)return [];
  const used=new Set<string>();
  for(const row of group.rows){
    if(!row||typeof row!=='object'||typeof row.port!=='string'||!/^\d{1,3}$/.test(row.port)||used.has(row.port)||
      typeof row.purpose!=='string'||!row.purpose.trim()||row.purpose.length>160||/[\x00-\x1f\x7f]/.test(row.purpose))return [];
    used.add(row.port);
  }
  return group.rows;
}
