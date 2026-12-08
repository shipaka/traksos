/** One short-lived in-memory navigation context. No vehicle/search data in URL or storage. */
export type InsuranceListRoute='#/insurance'|'#/insurance/requests'|'#/insurance/chats';
type Filter='action'|'active'|'all'|'closed'|'history';
type Snapshot={scope:string;route:InsuranceListRoute;caseId:string;filter:Filter;search:string;page:number};
let pending:Snapshot|null=null;
export function insuranceReturnScope(id:string|undefined,mode:string):string {
  return id?id+':'+mode:'';
}
export function rememberInsuranceReturn(event:{button:number;ctrlKey:boolean;metaKey:boolean;shiftKey:boolean;altKey:boolean;defaultPrevented:boolean},snapshot:Snapshot){
  if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.defaultPrevented||!snapshot.scope)return;
  pending={...snapshot};
}
export function insuranceReturnRoute(scope:string,caseId:string):InsuranceListRoute {
  return scope&&pending?.scope===scope&&pending.caseId===caseId?pending.route:'#/insurance/requests';
}
export function takeInsuranceReturn(scope:string,route:InsuranceListRoute):Snapshot|null {
  if(!scope||pending?.scope!==scope||pending.route!==route)return null;
  const value=pending;pending=null;return value;
}
if(typeof window!=='undefined'){
  window.addEventListener('traksos-auth-session-change',()=>{pending=null;});
  window.addEventListener('hashchange',()=>{
    if(pending&&location.hash!==pending.route&&location.hash!=='#/insurance/request/'+encodeURIComponent(pending.caseId))pending=null;
  });
}
