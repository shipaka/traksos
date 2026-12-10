export type AdminMiniSub={accountId:string;expiresAt:number;active:boolean;hasKey:boolean;revokedAt:number|null}|null;
export function isAdminMiniSub(value:unknown):value is AdminMiniSub{
  if(value===null)return true;
  if(!value||typeof value!=='object')return false;
  const s=value as Record<string,unknown>;
  return typeof s.accountId==='string'&&typeof s.expiresAt==='number'&&Number.isFinite(s.expiresAt)&&typeof s.active==='boolean'&&typeof s.hasKey==='boolean'&&(s.revokedAt===null||typeof s.revokedAt==='number'&&Number.isFinite(s.revokedAt));
}
export function miniAdminMsk(value:unknown):string{
  const ms=typeof value==='number'?value:typeof value==='string'?Date.parse(value):NaN;
  return Number.isFinite(ms)?new Date(ms).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК':'Не подтверждено';
}
export type SubPending={kind:'grant';expiresAt:number}|{kind:'revoke'};
export function subOperationConfirmed(value:AdminMiniSub,pending:SubPending):boolean{
  return pending.kind==='grant'?!!value&&value.active&&value.revokedAt===null&&value.expiresAt===pending.expiresAt:!!value&&value.revokedAt!==null&&!value.active&&!value.hasKey;
}
export function canSearchModel(make:string,model:string,validYear:boolean):boolean{return !!make.trim()&&!!model.trim()&&validYear;}
export function modelSearchParams(p:URLSearchParams):URLSearchParams{
  const result=new URLSearchParams(p);result.delete('code');result.delete('group');result.delete('page');return result;
}
export type ResearchKey={id:string;created_at:string;revoked_at:string|null};
export type ResearchKeyPage={status:'active'|'revoked';page:number;items:ResearchKey[];hasMore:boolean};
export function validResearchKeyPage(value:any,status:string,page:number):value is ResearchKeyPage{
  return !!value&&value.status===status&&value.page===page&&typeof value.hasMore==='boolean'&&Array.isArray(value.items)&&value.items.length<=20&&value.items.every((k:any)=>k&&typeof k.id==='string'&&typeof k.created_at==='string'&&Number.isFinite(Date.parse(k.created_at))&&(status==='active'?k.revoked_at===null:typeof k.revoked_at==='string'&&Number.isFinite(Date.parse(k.revoked_at))));
}
