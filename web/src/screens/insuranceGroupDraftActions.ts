const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
export type GarageChoice=Readonly<{id:string;label:string}>;
export type DraftPayload=Readonly<{retryKey:string;vehicleIds:readonly string[]}>;
export type DraftReply=Readonly<{id:string;vehicleIds:readonly string[];state:'draft';replayed:boolean;createdAt:string}>;

export function validGarageChoices(choices:readonly GarageChoice[],max:number){
  return Number.isSafeInteger(max)&&max>0&&Array.isArray(choices)&&
    choices.every(v=>v&&uuid(v.id)&&typeof v.label==='string'&&!!v.label.trim())&&
    new Set(choices.map(v=>v.id)).size===choices.length;
}
export function validDraftSelection(choices:readonly GarageChoice[],selected:readonly string[],max:number){
  if(!validGarageChoices(choices,max)||!Array.isArray(selected)||selected.length<1||selected.length>max||
    new Set(selected).size!==selected.length)return false;
  const allowed=new Set(choices.map(v=>v.id));
  return selected.every(v=>allowed.has(v));
}
export function freezeDraft(choices:readonly GarageChoice[],selected:readonly string[],max:number,retryKey:string):DraftPayload|null{
  if(!uuid(retryKey)||!validDraftSelection(choices,selected,max))return null;
  return Object.freeze({retryKey,vehicleIds:Object.freeze([...selected])});
}
export function decodeDraftReply(value:unknown,payload:DraftPayload):DraftReply|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const row=value as Record<string,unknown>;
  if(!uuid(row.id)||row.state!=='draft'||typeof row.replayed!=='boolean'||
    typeof row.createdAt!=='string'||!Number.isFinite(Date.parse(row.createdAt))||
    !Array.isArray(row.vehicleIds)||row.vehicleIds.length!==payload.vehicleIds.length||
    !row.vehicleIds.every((id,i)=>id===payload.vehicleIds[i]))return null;
  return Object.freeze({id:row.id,state:'draft',replayed:row.replayed,createdAt:row.createdAt,
    vehicleIds:Object.freeze([...payload.vehicleIds])});
}

/** Returning to selection must not discard an unconfirmed POST's retry key. */
export function canLeaveInsuranceDraft(busy:boolean,pending:DraftPayload|null,confirmed:boolean){
  return !busy&&pending===null&&!confirmed;
}
export function canLeaveInsuranceGroup(selected:string|null,writing:boolean,loading:boolean,attempted:boolean){
  return selected===null&&!writing&&!loading&&!attempted;
}
