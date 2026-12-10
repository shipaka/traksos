export type WorkExtraDraft={name:string;amount:number|null};
export function workDraftValidation(extras:readonly WorkExtraDraft[],result:string,note:string){
  return {
    invalidExtras:extras.some(x=>x.name.trim().length<2||x.amount===null||!Number.isSafeInteger(x.amount)||x.amount<=0),
    invalidNote:['cause_found','not_found'].includes(result)&&note.trim().length<10,
  };
}
export function canUnlockMiniDeletion(attempt:{filter:string;checked:boolean},filter:string,allowed:boolean,loading:boolean,loaded:boolean,error:string){
  return attempt.filter===filter&&attempt.checked&&allowed&&!loading&&loaded&&!error;
}
