import {getSessionEpoch} from '../api.ts';
type SearchScope='mine'|'incoming'|'archive';
type ContextKind={kind:'desktop'}|{kind:'search';query:string;scope:SearchScope};
type WorkContext=ContextKind&{orderId:string;epoch:number;phase:'leaving'|'order'|'returning'};
let saved:WorkContext|null=null;
const work=(url:string)=>url==='#/work';
const order=(url:string,id:string)=>url.split(/[/?]/)[2]===id&&url.startsWith('#/order/');
if(typeof window!=='undefined')window.addEventListener('traksos-auth-session-change',()=>{saved=null;});
if(typeof window!=='undefined')window.addEventListener('hashchange',event=>{
  if(!saved)return;
  const from=new URL(event.oldURL).hash,to=new URL(event.newURL).hash;
  if(saved.epoch!==getSessionEpoch()){saved=null;return;}
  if(saved.phase==='leaving'&&work(from)&&order(to,saved.orderId)){saved.phase='order';return;}
  if(saved.phase==='order'&&order(from,saved.orderId)){
    if(order(to,saved.orderId))return; // Tabs of the same requested order.
    if(work(to)){saved.phase='returning';return;}
  }
  saved=null;
});
export function rememberWorkContext(event:{button:number;defaultPrevented:boolean;metaKey:boolean;ctrlKey:boolean;shiftKey:boolean;altKey:boolean},id:string,context:ContextKind){
  if(event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!work(location.hash))return;
  saved={...context,orderId:id,epoch:getSessionEpoch(),phase:'leaving'};
}
export function hasWorkContext(id:string){
  return saved?.orderId===id&&saved.epoch===getSessionEpoch()&&saved.phase==='order';
}
export function takeWorkContext<K extends ContextKind['kind']>(kind:K){
  if(!saved||!work(location.hash)||saved.phase!=='returning'||saved.epoch!==getSessionEpoch())return null;
  const context=saved;
  saved=null;
  return context.kind===kind?context as WorkContext&Extract<ContextKind,{kind:K}>:null;
}
