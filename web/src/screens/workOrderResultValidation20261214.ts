export type WorkResultExtra={name:string;amount:number|null};
// Never silently omit a user-entered expense from the submitted work result.
export function validateWorkResultDraft(extras:readonly WorkResultExtra[],result:string,note:string){
  return {
    invalidExtras:extras.some(x=>x.name.trim().length<2||x.amount===null||!Number.isSafeInteger(x.amount)||x.amount<=0),
    invalidNote:['cause_found','not_found'].includes(result)&&note.trim().length<10,
  };
}
