export type MapSpecialty=''|'refrigeration'|'truck_wash';
export const mapSpecialty=(value:unknown):MapSpecialty=>value==='refrigeration'||value==='truck_wash'?value:'';
export type PartnerMapReturn={view:{lat:number;lng:number;zoom:number};query:string;id:string;fromList:boolean;need?:MapSpecialty};
const key='traksosPartnerMapReturn20261210';
export function validPartnerMapReturn(value:unknown):PartnerMapReturn|null{
  if(!value||typeof value!=='object')return null;
  const r=value as PartnerMapReturn;
  if(!r.view||!Number.isFinite(r.view.lat)||Math.abs(r.view.lat)>85.05||!Number.isFinite(r.view.lng)||Math.abs(r.view.lng)>180||!Number.isInteger(r.view.zoom)||r.view.zoom<2||r.view.zoom>12||typeof r.query!=='string'||r.query.length>200||typeof r.id!=='string'||!r.id||r.id.length>120||typeof r.fromList!=='boolean')return null;
  return {view:{lat:r.view.lat,lng:r.view.lng,zoom:r.view.zoom},query:r.query,id:r.id,fromList:r.fromList,...(mapSpecialty(r.need)?{need:mapSpecialty(r.need)}:{})};
}
const root=()=>['','#','#/'].includes(location.hash);
export function readPartnerMapReturn():PartnerMapReturn|null{
  return root()?validPartnerMapReturn(history.state?.[key]):null;
}
export function rememberPartnerMapReturn(value:PartnerMapReturn){
  const safe=validPartnerMapReturn(value);
  if(!root()||!safe)return;
  try{history.replaceState({...history.state,[key]:safe},'');}catch{/* navigation remains available */}
}
export function clearPartnerMapReturn(){
  if(!root()||!history.state?.[key])return;
  const next={...history.state};delete next[key];
  try{history.replaceState(next,'');}catch{/* no cached partner records */}
}
