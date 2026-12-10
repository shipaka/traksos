/** One short-lived, account-scoped return context. No storage or URL query containing search text. */
export type InspectionListRoute='#/inspections'|'#/inspections/processing';
export type InspectionReturnSnapshot={scope:string;route:InspectionListRoute;caseId:string;view:'active'|'history';search:string;page:number};
type LinkClick={button:number;ctrlKey:boolean;metaKey:boolean;shiftKey:boolean;altKey:boolean;defaultPrevented:boolean};
export function createInspectionReturnContext(){
  let pending:InspectionReturnSnapshot|null=null;
  return {
    remember(event:LinkClick,snapshot:InspectionReturnSnapshot){
      if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.defaultPrevented||!snapshot.scope)return;
      pending={...snapshot};
    },
    route(scope:string,id:string):InspectionListRoute{
      return scope&&pending?.scope===scope&&pending.caseId===id?pending.route:'#/inspections';
    },
    take(scope:string,route:InspectionListRoute):InspectionReturnSnapshot|null{
      if(!scope||pending?.scope!==scope||pending.route!==route)return null;
      const result=pending;pending=null;return result;
    },
    clear(){pending=null;},
    navigate(hash:string){
      if(pending&&hash!==pending.route&&hash!=='#/inspections/'+encodeURIComponent(pending.caseId))pending=null;
    },
  };
}
export const inspectionReturn=createInspectionReturnContext();
if(typeof window!=='undefined'){
  window.addEventListener('traksos-auth-session-change',()=>inspectionReturn.clear());
  window.addEventListener('hashchange',()=>inspectionReturn.navigate(location.hash));
}
export function inspectionStageLabels(status:string){
  if(status==='rejected')return [{label:'Отклонено',state:'current'}];
  if(status==='cancelled')return [{label:'Отменено',state:'current'}];
  return ['Получено','Назначено','Осмотр','Завершено'].map((label,index)=>({
    label,state:status==='completed'?'passed':status==='sent_to_partner'&&index===1?'current':''
  }));
}
export function inspectionNoteValid(status:'completed'|'rejected',note:string){
  return note.trim().length>=(status==='completed'?5:1);
}
