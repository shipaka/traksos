import {bad} from '../http/router.ts';

export const staffRoles=['accountant','analyst','advertiser'] as const;
export type StaffRole=typeof staffRoles[number];
export const directoryStates=['current','active','blocked','invited','expired','ended'] as const;
export type DirectoryState=typeof directoryStates[number];
export type StaffDirectoryQuery={state:DirectoryState;role:StaffRole|null;cursor:string|null;limit:number};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const isStaffId=(value:unknown):value is string=>typeof value==='string'&&uuid.test(value);
export const isStaffRole=(value:unknown):value is StaffRole=>staffRoles.some(role=>role===value);
export function parseStaffDirectoryQuery(query:URLSearchParams):StaffDirectoryQuery{
  const keys=['state','role','cursor','limit'];
  const seen=new Set<string>();
  for(const key of query.keys()){
    if(!keys.includes(key)||seen.has(key))throw bad('invalid_staff_directory_query','Проверьте параметры списка сотрудников');
    seen.add(key);
  }
  const state=query.get('state')??'current';
  const role=query.get('role');
  const cursor=query.get('cursor');
  const limitText=query.get('limit')??'30';
  if(!directoryStates.some(s=>s===state)||(role!==null&&!isStaffRole(role))||
    (cursor!==null&&!isStaffId(cursor))||!/^([1-9]|[1-4][0-9]|50)$/.test(limitText))
    throw bad('invalid_staff_directory_query','Проверьте параметры списка сотрудников');
  return {state:state as DirectoryState,role:role as StaffRole|null,cursor,limit:Number(limitText)};
}
