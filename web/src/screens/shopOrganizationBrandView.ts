import {readPreference,readSave,readChoices,readBrowse,type SaveCommand,type BrowseCommand} from './shopBrandPreferenceView.ts';

type Obj=Record<string,unknown>;
const obj=(x:unknown):x is Obj=>typeof x==='object'&&x!==null&&!Array.isArray(x);
const exact=(x:Obj,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const epoch=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
export type OrganizationScope={organizationId:string;legalEpoch:string;membershipId:string;authorityRevision:string};
// Supplied by the canonical authenticated host, never derived from a legacy
// account ID, URL, saved draft, or a free-form organization selector.
export type ShopOrganizationContext={organizationId:string;membershipId:string;legalEpoch:string;displayName:string};
export function validOrganizationContext(x:unknown):x is ShopOrganizationContext{
  return obj(x)&&exact(x,['organizationId','membershipId','legalEpoch','displayName'])&&
    uuid(x.organizationId)&&uuid(x.membershipId)&&epoch(x.legalEpoch)&&
    typeof x.displayName==='string'&&x.displayName.trim().length>0&&x.displayName.length<=250&&!/[\p{C}]/u.test(x.displayName);
}
export function readOrganizationScope(x:unknown):OrganizationScope|null{
  if(!obj(x)||!exact(x,['organizationId','membershipId','legalEpoch','authorityRevision'])||
    !uuid(x.organizationId)||!uuid(x.membershipId)||!epoch(x.legalEpoch)||!epoch(x.authorityRevision))return null;
  return {organizationId:x.organizationId,membershipId:x.membershipId,legalEpoch:x.legalEpoch,authorityRevision:x.authorityRevision};
}
export function scopeMatches(x:OrganizationScope,y:OrganizationScope){
  return x.organizationId===y.organizationId&&x.membershipId===y.membershipId&&x.legalEpoch===y.legalEpoch&&x.authorityRevision===y.authorityRevision;
}
export function readOrganizationCapability(x:unknown,host:ShopOrganizationContext,category:string){
  if(!obj(x)||!exact(x,['scope','preference','canEdit','canBrowse'])||typeof x.canEdit!=='boolean'||typeof x.canBrowse!=='boolean')return null;
  const scope=readOrganizationScope(x.scope),preference=readPreference(x.preference,category);
  if(!scope||!preference||scope.organizationId!==host.organizationId||scope.membershipId!==host.membershipId||scope.legalEpoch!==host.legalEpoch)return null;
  return {scope,preference,canEdit:x.canEdit,canBrowse:x.canBrowse};
}
function unwrap(x:unknown,scope:OrganizationScope):Obj|null{
  if(!obj(x))return null;
  const actual=readOrganizationScope(x.scope);
  if(!actual||!scopeMatches(actual,scope))return null;
  const {scope:_,...rest}=x;
  return rest;
}
export function readOrganizationSave(x:unknown,cmd:SaveCommand&{scope:OrganizationScope}){
  const payload=unwrap(x,cmd.scope);
  return payload?readSave(payload,cmd):null;
}
export function readOrganizationChoices(x:unknown,scope:OrganizationScope,category:string,page:number){
  const payload=unwrap(x,scope);
  return payload?readChoices(payload,category,page):null;
}
export function readOrganizationBrowse(x:unknown,cmd:BrowseCommand&{scope:OrganizationScope}){
  const payload=unwrap(x,cmd.scope);
  return payload?readBrowse(payload,cmd):null;
}
