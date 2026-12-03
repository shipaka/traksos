import type {StaffRole} from './platformStaffView.ts';
export type StaffCommand=
  |{kind:'invite';phone:string;role:StaffRole}
  |{kind:'accept';id:string;role:StaffRole}
  |{kind:'end';id:string};
export type StaffCommandOutcome='invited'|'accepted'|'ended'|'rejected'|'uncertain';
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function staffCommandRequest(command:StaffCommand){
  if(command.kind==='invite')return {path:'/invite',body:{phone:command.phone,role:command.role}};
  if(!idPattern.test(command.id))throw Error('invalid staff command');
  return {path:'/'+encodeURIComponent(command.id)+'/'+command.kind,body:{}};
}
export function staffCommandReceipt(command:StaffCommand,response:unknown):StaffCommandOutcome{
  if(!response||typeof response!=='object'||Array.isArray(response))return 'uncertain';
  const v=response as Record<string,unknown>,keys=Object.keys(v);
  if(command.kind==='end')return keys.length===1&&v.ended===true?'ended':'uncertain';
  if(keys.length!==4||!['id','role','state','expiresAt'].every(k=>keys.includes(k))||
    typeof v.id!=='string'||!idPattern.test(v.id)||v.role!==command.role||
    typeof v.expiresAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v.expiresAt))return 'uncertain';
  const time=new Date(v.expiresAt);
  if(!Number.isFinite(time.getTime())||time.toISOString()!==v.expiresAt)return 'uncertain';
  if(command.kind==='invite')return v.state==='invited'?'invited':'uncertain';
  return v.id===command.id&&v.state==='active'?'accepted':'uncertain';
}
/** A timeout, malformed receipt or server error may follow a committed write.
 * Never call it a rejection, and never retry automatically. */
export function staffCommandFailure(status:unknown):StaffCommandOutcome{
  return typeof status==='number'&&[400,401,403,404,409,413,429].includes(status)?'rejected':'uncertain';
}
export const staffCommandMessages:Record<StaffCommandOutcome,string>={
  invited:'Сервер подтвердил создание приглашения.',
  accepted:'Сервер подтвердил принятие назначения.',
  ended:'Сервер подтвердил завершение назначения.',
  rejected:'Сервер отклонил запрос. Проверьте обновлённый список и условия доступа.',
  uncertain:'Результат действия не подтверждён. Проверьте обновлённые назначения перед повторной отправкой.',
};
