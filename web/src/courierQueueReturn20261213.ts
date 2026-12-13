/** The courier queue remembers a round trip in memory only. Never put search
 * text, order addresses or the handoff code in storage or the URL. */
type Return={scope:string;id:string;view:'active'|'history';page:number;number:string};
type Click={button:number;ctrlKey:boolean;metaKey:boolean;shiftKey:boolean;altKey:boolean;defaultPrevented:boolean};
let pending:Return|null=null;
export function rememberCourierQueueReturn(e:Click,record:Return){
  if(e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||e.defaultPrevented||!record.scope)return;
  pending={...record};
}
export function takeCourierQueueReturn(scope:string){
  const value=scope&&pending?.scope===scope?pending:null;
  pending=null;
  return value;
}
if(typeof window!=='undefined'){
  window.addEventListener('traksos-auth-session-change',()=>{pending=null;});
  window.addEventListener('hashchange',()=>{
    if(pending&&location.hash!=='#/courier/jobs'&&location.hash!=='#/courier/jobs/'+encodeURIComponent(pending.id))pending=null;
  });
}
