import {isStoQuoteFresh} from './stoCatalogQuoteView.ts';
import {catalogDraft,makeCatalogReplace,sameCatalogOwner,type CatalogOwnerScope,type CatalogView,type CatalogDraftItem} from './stoServiceCatalogEditorModel.ts';

type Body=Readonly<{expectedVersion:number;requestKey:string;items:readonly CatalogDraftItem[]}>;
type Pending=Readonly<{scope:CatalogOwnerScope;body:Body;attempt:number;phase:'sending'|'uncertain'|'confirmed';
  fingerprint:string|null;confirmedAt:number|null}>;
function ensure(v:unknown):asserts v{if(!v)throw Error('Catalog save unavailable');}
export function catalogSaveMatches(p:Pending,scope:CatalogOwnerScope,view:CatalogView,now:number){
  return p.phase==='confirmed'&&p.confirmedAt!==null&&sameCatalogOwner(p.scope,scope)&&
    sameCatalogOwner(view.scope,scope)&&view.receivedAt>=p.confirmedAt&&isStoQuoteFresh(view.receivedAt,now)&&
    view.version===p.body.expectedVersion+1&&view.fingerprint===p.fingerprint&&
    JSON.stringify(catalogDraft(view))===JSON.stringify(p.body.items);
}
/** Parent-owned memory only. Unresolved writes are never discarded on remount. */
export class StoServiceCatalogSave{
  private p:Pending|null=null;
  private serial=0;
  private listeners=new Set<()=>void>();
  snapshot=()=>this.p;
  subscribe=(fn:()=>void)=>{this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};};
  private set(p:Pending|null){this.p=p?Object.freeze(p):null;this.listeners.forEach(fn=>fn());}
  begin(scope:CatalogOwnerScope,view:CatalogView,now:number,items:readonly CatalogDraftItem[],requestKey:string,confirmed:boolean){
    ensure(!this.p);
    const raw=makeCatalogReplace(scope,view,now,items,requestKey,confirmed);
    const body:Body=Object.freeze({...raw,items:Object.freeze(raw.items.map(i=>Object.freeze({...i,tax:Object.freeze({...i.tax})})))});
    const p:Pending={scope:Object.freeze({...scope}),body,attempt:++this.serial,phase:'sending',fingerprint:null,confirmedAt:null};
    this.set(p);return p;
  }
  retry(scope:CatalogOwnerScope,confirmed:boolean){
    const p=this.p;ensure(p&&p.phase==='uncertain'&&sameCatalogOwner(p.scope,scope)&&confirmed===true);
    const next:Pending={...p,attempt:++this.serial,phase:'sending'};this.set(next);return next;
  }
  uncertain(attempt:number){const p=this.p;if(p?.attempt===attempt&&p.phase==='sending')this.set({...p,phase:'uncertain'});}
  settle(attempt:number,raw:unknown,now:number){
    const p=this.p;if(!p||p.attempt!==attempt||p.phase!=='sending')return false;
    const a=raw as Record<string,unknown>|null;
    if(!a||typeof a!=='object'||Array.isArray(a)||a.centerId!==p.scope.centerId||
      a.requestKey!==p.body.requestKey||a.revision!==String(p.body.expectedVersion+1)||
      typeof a.fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(a.fingerprint)||!Number.isFinite(now)||now<0){
      this.uncertain(attempt);return false;
    }
    this.set({...p,phase:'confirmed',fingerprint:a.fingerprint,confirmedAt:now});return true;
  }
  reconcile(scope:CatalogOwnerScope,view:CatalogView,now:number){
    if(!this.p||!catalogSaveMatches(this.p,scope,view,now))return false;
    this.set(null);return true;
  }
}
