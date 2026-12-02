import {isStoQuoteFresh} from './stoCatalogQuoteView.ts';
import {catalogDraft,sameCatalogOwner,type CatalogOwnerScope,type CatalogView,type CatalogDraftItem} from './stoServiceCatalogEditorModel.ts';

export function catalogDraftChanged(base:CatalogView,draft:readonly CatalogDraftItem[]){
  const sorted=(items:readonly CatalogDraftItem[])=>[...items].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
  return JSON.stringify(sorted(catalogDraft(base)))!==JSON.stringify(sorted(draft));
}

/** Refresh only the freshness proof; never silently rebase a full replacement. */
export function canRefreshCatalogDraft(scope:CatalogOwnerScope,base:CatalogView,next:CatalogView,now:number){
  return sameCatalogOwner(scope,base.scope)&&sameCatalogOwner(scope,next.scope)&&
    next.receivedAt>=base.receivedAt&&isStoQuoteFresh(next.receivedAt,now)&&
    base.version===next.version&&base.fingerprint===next.fingerprint&&
    JSON.stringify(base.items)===JSON.stringify(next.items);
}
