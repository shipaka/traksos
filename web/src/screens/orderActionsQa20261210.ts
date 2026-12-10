export type ConfirmMode=null|'menu'|'extras'|'not_done'|'refuse';
export type ConfirmDraft={mode:ConfirmMode;reasons:{extras:string;not_done:string};usePts:boolean;pts:number|null|undefined;focus:boolean;pending:boolean;inFlight:boolean};
export type EmergencyDraft={open:boolean;reason:string;focus:boolean;pending:boolean;inFlight:boolean};
export function newConfirmDraft():ConfirmDraft{return {mode:null,reasons:{extras:'',not_done:''},usePts:false,pts:undefined,focus:false,pending:false,inFlight:false};}
export function newEmergencyDraft():EmergencyDraft{return {open:false,reason:'',focus:false,pending:false,inFlight:false};}
export function boundedText(value:string,min:number,max:number):boolean{return value.trim().length>=min&&value.length<=max;}
export function appliedPoints(enabled:boolean,requested:number|null,max:number):number{
  return enabled&&Number.isSafeInteger(max)&&max>0&&Number.isSafeInteger(requested)&&requested!>=0?Math.min(requested!,max):0;
}
export function paymentTime(value:unknown,format:(value:string)=>string):string{
  return typeof value==='string'&&Number.isFinite(Date.parse(value))?format(value):'Дата операции не указана';
}

// A transport failure is not proof of an unsuccessful order mutation.
export function orderDecisionReadback(value:unknown,orderId:string):boolean {
  if(!value||typeof value!=='object')return false;
  const row=value as Record<string,unknown>;
  return row.id===orderId&&row.you==='client'&&typeof row.status==='string'&&row.status.length>0;
}
