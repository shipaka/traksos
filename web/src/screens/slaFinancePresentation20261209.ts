export function validSlaNote(note:string):boolean{return note.trim().length>=10&&note.length<=1200;}
export function slaReviewMatches(row:{review_state?:unknown;review_note?:unknown},state:string,note:string):boolean{
  return row.review_state===state&&row.review_note===note.trim();
}
export function ledgerOperationMatches(row:{id?:unknown;order_number?:unknown;created_at?:unknown},query:string):boolean{
  const q=query.trim().replace(/^№\s*/u,'').toLocaleLowerCase('ru');
  if(!q)return true;
  return [row.id,row.order_number,row.created_at].some(x=>x!=null&&String(x).toLocaleLowerCase('ru').includes(q));
}
