export type TaskState='assigned'|'in_progress'|'reported_done'|'accepted'|'cancelled';
export type TaskAction='start'|'report'|'accept'|'return'|'cancel';
export type TaskFilter='all'|'work'|'review'|'closed';
export type TaskCommand={kind:'create'|'action';body:Record<string,unknown>;taskId?:string};
const expected:Record<TaskAction,TaskState>={start:'in_progress',report:'reported_done',accept:'accepted',return:'in_progress',cancel:'cancelled'};
const states:TaskState[]=['assigned','in_progress','reported_done','accepted','cancelled'];
const uuid=(v:unknown)=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const object=(v:unknown):Record<string,unknown>|null=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:null;
function version(v:unknown):v is number{return typeof v==='number'&&Number.isInteger(v)&&v>=1&&v<=10000;}
export function moscowDay(now=new Date()){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value).join('-');
}
export function pastTaskDue(due:string,now=new Date()){return /^\d{4}-\d{2}-\d{2}$/.test(due)&&due<moscowDay(now);}
export function taskDueLabel(due:string|null,state:TaskState,now=new Date()){
  if(!due)return '';
  const d=/^(\d{4})-(\d{2})-(\d{2})$/.exec(due);
  if(!d)return ' · срок не распознан';
  const past=(state==='assigned'||state==='in_progress')&&pastTaskDue(due,now);
  return ' · до '+d[3]+'.'+d[2]+'.'+d[1]+' (МСК)'+(past?' · срок прошёл':'');
}
export function taskHistoryTime(value:string){
  const d=new Date(value);
  return Number.isFinite(d.getTime())?d.toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК':'Дата не распознана';
}
export function taskFilterMatches(state:TaskState,filter:TaskFilter){
  return filter==='all'||(filter==='work'&&(state==='assigned'||state==='in_progress'))||
    (filter==='review'&&state==='reported_done')||(filter==='closed'&&(state==='accepted'||state==='cancelled'));
}
export const taskNoteFields:Record<TaskAction,{label:string;required:boolean;hint:string}>={
  start:{label:'Комментарий к началу',required:false,hint:'Необязательно: уточните, с чего начинаете.'},
  report:{label:'Результат работы',required:true,hint:'Укажите, что выполнено.'},
  accept:{label:'Комментарий к приёмке',required:false,hint:'Необязательно: добавьте замечания.'},
  return:{label:'Причина возврата',required:true,hint:'Укажите, что требуется доработать.'},
  cancel:{label:'Причина отмены',required:true,hint:'Объясните, почему задание отменяется.'}
};
function matchesAction(id:unknown,state:unknown,v:unknown,cmd:TaskCommand){
  const action=cmd.body.action;
  return uuid(id)&&id===cmd.taskId&&typeof action==='string'&&Object.prototype.hasOwnProperty.call(expected,action)&&
    state===expected[action as TaskAction]&&version(v)&&version(cmd.body.expectedVersion)&&v===cmd.body.expectedVersion+1;
}
export function validTaskPostResult(value:unknown,cmd:TaskCommand){
  const r=object(value);
  if(!r||typeof r.replayed!=='boolean'||!uuid(r.id))return false;
  return cmd.kind==='create'||matchesAction(r.id,r.state,r.version,cmd);
}
export function checkedTaskReceipt(value:unknown,id:string,scope:string,cmd?:TaskCommand|null):'confirmed'|'unconfirmed'|'invalid'{
  const r=object(value);
  if(!r||r.requestId!==id||r.scopeId!==scope)return 'invalid';
  if(r.confirmed===false)return 'unconfirmed';
  if(r.confirmed!==true||!uuid(r.taskId)||!version(r.version)||!states.includes(r.state as TaskState))return 'invalid';
  if(cmd&&(cmd.body.requestId!==id||(cmd.kind==='create'?(r.version!==1||r.state!=='assigned'):!matchesAction(r.taskId,r.state,r.version,cmd))))return 'invalid';
  return 'confirmed';
}
