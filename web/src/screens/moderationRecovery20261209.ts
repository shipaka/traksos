export type CaseMutation={kind:'decide';decision:string;note:string}|{kind:'priority';priority:number}|{kind:'reopen'};
export type CaseState={id:string;status:string;decision?:string|null;decisionNote?:string|null;priority?:number};
export function matchesCaseState(id:string,state:CaseState|null|undefined,mutation:CaseMutation):boolean{
  if(!state||state.id!==id)return false;
  if(mutation.kind==='decide')return state.status==='resolved'&&state.decision===mutation.decision&&(state.decisionNote??'').trim()===mutation.note.trim();
  if(mutation.kind==='priority')return state.status==='open'&&state.priority===mutation.priority;
  return state.status==='open'&&state.decision==null;
}
type AppealRow={id:string;kind:string;text?:string|null};
export type AppealAttempt={text:string;before:Record<string,string>};
export function freezeAppeal(text:string,rows:AppealRow[]):AppealAttempt{
  return {text:text.trim(),before:Object.fromEntries(rows.filter(r=>r.kind==='appeal').map(r=>[r.id,r.text??'']))};
}
/** The API appends text to an existing open appeal. An unchanged prior copy is not evidence. */
export function appealEvidence(attempt:AppealAttempt,rows:AppealRow[]):boolean{
  return rows.some(row=>row.kind==='appeal'&&typeof row.text==='string'&&
    (Object.prototype.hasOwnProperty.call(attempt.before,row.id)
      ?row.text!==attempt.before[row.id]&&row.text===attempt.before[row.id]+'\n— '+attempt.text
      :row.text===attempt.text));
}
export function reviewEvidence(id:string,rows:{id:string;disputed?:boolean}[]):boolean{
  return rows.some(row=>row.id===id&&row.disputed===true);
}
export function sameModerationScope(expected:string,current:string):boolean{return expected===current;}
