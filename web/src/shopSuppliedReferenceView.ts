import { catalogAdmissionReason } from '../../server/src/domain/shopSearchTerms.ts';

export type ShopSuppliedReference = {
  brand:string;
  article:string;
  name:string;
  category:string;
};

function displayText(value:unknown, maxLength:number):value is string {
  return typeof value==='string'&&value.length<=maxLength&&!!value.trim()&&!/[\p{Cc}\p{Cf}]/u.test(value);
}

export function readShopSuppliedReference(raw:unknown, page:number):ShopSuppliedReference|null {
  if(!raw||typeof raw!=='object')return null;
  const result=raw as Record<string,unknown>;
  if(result.catalogReferenceVersion!==1||result.page!==page||result.offersEnabled!==false||
    !Array.isArray(result.catalogReferences)||result.catalogReferences.length!==1)return null;

  const entry:unknown=result.catalogReferences[0];
  if(!entry||typeof entry!=='object'||Array.isArray(entry)||Object.keys(entry).length!==4)return null;
  const {brand,article,name,category}=entry as Record<string,unknown>;
  if(!displayText(brand,80)||!displayText(article,40)||!displayText(name,250)||!displayText(category,24)||
    !/^[A-Za-z0-9][A-Za-z0-9АаСс ._+/-]{1,39}$/.test(article)||!/^[a-z][a-z0-9_]*$/.test(category))return null;

  // The printed catalogue number keeps every separator in the TangDe source.
  const printedTangDe=brand==='TangDe'&&/^TD04-63-1[0-9]{2}[AB]{2}-[0-9]{6}$/.test(article);
  if(catalogAdmissionReason({brand,article:printedTangDe?'':article,name}))return null;

  return {brand,article,name,category};
}
