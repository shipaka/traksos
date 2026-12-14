export type WorkResultExtra={name:string;amount:number|null};
// Never silently omit a user-entered expense from the submitted work result.
export function validateWorkResultDraft(extras:readonly WorkResultExtra[],result:string,note:string){
  return {
    invalidExtras:extras.some(x=>x.name.trim().length<2||x.amount===null||!Number.isSafeInteger(x.amount)||x.amount<=0),
    invalidNote:['cause_found','not_found'].includes(result)&&note.trim().length<10,
  };
}

export type WorkResultFields={extras:WorkResultExtra[];result:string;note:string};
export type WorkDraftStage='working'|'awaiting_confirmation';
export type ScopedWorkDraft=WorkResultFields&{stage:WorkDraftStage};
type WorkSnapshot={id?:string;you?:string;service?:string;status?:string;unilateralClosure?:{status?:string}|null};
// Session and order identity are already isolated by OrderForSession's key.
export function workDraftStage(snapshot:WorkSnapshot|null|undefined,orderId:string):WorkDraftStage|null{
  if(!snapshot||snapshot.id!==orderId||snapshot.you!=='performer'||snapshot.service==='consult'||['pending_client','disputed'].includes(snapshot.unilateralClosure?.status??''))return null;
  return snapshot.status==='working'||snapshot.status==='awaiting_confirmation'?snapshot.status:null;
}
export function visibleWorkDraft(draft:ScopedWorkDraft|null,stage:WorkDraftStage|null):ScopedWorkDraft|null{
  return draft&&stage&&draft.stage===stage?draft:null;
}
