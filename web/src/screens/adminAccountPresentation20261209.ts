export function manualPhone(raw:string):string|null{
  const d=raw.replace(/\D/g,'');
  if(d.length===11&&(d[0]==='7'||d[0]==='8'))return '+7'+d.slice(1);
  if(d.length===10&&d[0]==='9')return '+7'+d;
  return null;
}
export function manualRoleError(roles:readonly string[]):string{
  if(!roles.length)return 'Выберите хотя бы одну роль.';
  if(roles.length>3)return 'Выберите максимум три роли.';
  const client=roles.includes('client')||roles.includes('driver');
  const provider=['master','tow','service'].some(r=>roles.includes(r));
  const insurer=roles.includes('insurer')||roles.includes('inspection_operator');
  const courier=roles.includes('courier');
  if((client&&(provider||courier))||(insurer&&(client||provider||courier))||(courier&&provider)||(roles.includes('client')&&roles.includes('driver')))
    return 'Несовместимые категории: для другой деятельности нужен отдельный аккаунт.';
  if(roles.includes('tow')&&(roles.includes('master')||roles.includes('service')))return 'Эвакуатор оформляется отдельным рабочим аккаунтом.';
  return '';
}
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
export function validManualReceipt(x:unknown,phone:string,roles:readonly string[]):boolean{
  if(!record(x)||x.activation!=='sms_reset'||!record(x.user))return false;
  const u=x.user;
  return uuid(u.id)&&u.phone===phone&&(u.name===null||typeof u.name==='string')&&Array.isArray(u.roles)&&u.roles.length===roles.length&&roles.every(r=>u.roles instanceof Array&&u.roles.includes(r));
}
export function validInviteReceipt(x:unknown,phone:string,now:number):boolean{
  if(!record(x)||!record(x.user)||!uuid(x.user.id)||x.user.phone!==phone||typeof x.temporaryPassword!=='string'||!x.temporaryPassword.trim()||typeof x.expiresAt!=='string')return false;
  const expires=Date.parse(x.expiresAt);
  return Number.isFinite(expires)&&expires>now;
}
export type InsuranceAccessSnapshot={registrationOpen:boolean;primaryConfigured:boolean;registeredCount:number};
export function validInsuranceAccess(x:unknown):x is InsuranceAccessSnapshot{
  return record(x)&&typeof x.registrationOpen==='boolean'&&typeof x.primaryConfigured==='boolean'&&typeof x.registeredCount==='number'&&Number.isSafeInteger(x.registeredCount)&&x.registeredCount>=0;
}
export const moscowAccessTime=(s:string)=>new Date(s).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
