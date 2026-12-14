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

/** A matching authorized read confirms current content, not a unique write receipt. */
export function workResultMatches(snapshot:unknown,orderId:string,expected:WorkResultFields):boolean{
  if(!snapshot||typeof snapshot!=='object')return false;
  const d=snapshot as WorkSnapshot&{result?:unknown;resultNote?:unknown;bill?:{extras?:unknown}};
  if(d.id!==orderId||d.you!=='performer'||d.service==='consult'||!['awaiting_confirmation','completed'].includes(d.status??'')||d.result!==expected.result)return false;
  if((d.resultNote??'')!==expected.note)return false;
  const rows=d.bill?.extras;
  if(!Array.isArray(rows)||rows.length!==expected.extras.length)return false;
  return rows.every((x,i)=>x&&typeof x==='object'&&x.name===expected.extras[i].name&&x.amount===expected.extras[i].amount);
}
