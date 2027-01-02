export type CollaborationRow={id:string;name?:string|null;kind?:string;pref?:string|null;rating?:number|null;jobs?:number;last_at?:string|null;last_service?:string|null;line_status?:string};
export function decodeCollaborators(value:unknown):CollaborationRow[]{
  if(!Array.isArray(value)||value.some(row=>!row||typeof row!=='object'||typeof row.id!=='string'||!row.id||
    (row.pref!=null&&!['fav','hide'].includes(row.pref))||
    (row.rating!=null&&(typeof row.rating!=='number'||!Number.isFinite(row.rating)))))
    throw new Error('Не удалось проверить список знакомых исполнителей');
  return value;
}
const callServices=['electric','air','autonomy','tyre','diag','hydraulics','tow'];
export function previousCallService(row:CollaborationRow):string|null{
  if(row.last_service==='consult')return null;
  if(row.kind==='tow')return 'tow';
  return row.last_service&&callServices.includes(row.last_service)?row.last_service:null;
}
export function confirmedCollaborator(rows:CollaborationRow[]|null,id:string):CollaborationRow|undefined{
  return rows?.find(row=>row.id===id&&row.pref!=='hide');
}
