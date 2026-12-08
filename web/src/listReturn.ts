/** One short-lived, account/role-scoped list return. No search terms or
 * identifiers persisted in storage or copied into a URL. Never authorizes data. */
export type ListSnapshot = {scope:string;key:string;source:string;target:string;back:string;row:string;state:unknown;readFailed?:boolean};
export function createListReturnStore(){
  let pending:ListSnapshot|null=null;
  return {
    remember(value:ListSnapshot){if(value.scope)pending=value;},
    peek(scope:string,key:string,hash:string){
      return !!scope&&pending?.scope===scope&&pending.key===key&&(pending.source===hash||pending.back===hash)?pending:null;
    },
    back(scope:string,target:string,fallback:string){
      return scope&&pending?.scope===scope&&pending.target===target?pending.back:fallback;
    },
    move(hash:string){if(pending&&![pending.source,pending.target,pending.back].includes(hash))pending=null;},
    clear(){pending=null;},
    isCurrent(value:ListSnapshot){return pending===value;},
    consume(value:ListSnapshot){if(pending===value)pending=null;}
  };
}
const store=createListReturnStore();
export function listScope(id:string|undefined,mode:string){return id?id+':'+mode:'';}
export function peekListReturn(scope:string,key:string){return store.peek(scope,key,location.hash);}
export function listBack(scope:string,fallback:string){return store.back(scope,location.hash,fallback);}
export function rememberListReturn(scope:string,key:string,target:string,back:string,row:string,state:unknown,readFailed=false){
  store.remember({scope,key,source:location.hash,target,back,row,state,readFailed});
}
export function rememberListClick(event:{button:number;ctrlKey:boolean;metaKey:boolean;shiftKey:boolean;altKey:boolean;defaultPrevented:boolean},scope:string,key:string,target:string,back:string,row:string,state:unknown){
  if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||event.defaultPrevented)return;
  rememberListReturn(scope,key,target,back,row,state);
}
export function restoreListRow(snapshot:ListSnapshot|null){
  if(!snapshot||!store.isCurrent(snapshot))return;
  const row=Array.from(document.querySelectorAll<HTMLElement>('[data-list-return-row]')).find(el=>el.dataset.listReturnRow===snapshot.row);
  if(row){row.focus({preventScroll:true});row.scrollIntoView({block:'center',inline:'nearest'});}
  store.consume(snapshot);
}
if(typeof window!=='undefined'){
  window.addEventListener('traksos-auth-session-change',()=>store.clear());
  window.addEventListener('hashchange',()=>store.move(location.hash));
}
