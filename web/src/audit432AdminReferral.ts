/** Presentation only; server-side ACL, search and ledger values are unchanged. */
export function normalizeVisibleSearch(value:string):string{
  return value.trim().replace(/^№\s*(?=\d+$)/,'').toLocaleLowerCase('ru-RU');
}
export function normalizeAdminLookup(value:string):string{
  return value.trim().replace(/^№\s*(?=\d+$)/,'');
}
export function dispatchMatches(query:string,values:readonly unknown[]):boolean{
  const needle=normalizeVisibleSearch(query);
  return !needle||values.some(value=>normalizeVisibleSearch(String(value??'')).includes(needle));
}
export function formatReferralPoints(kopecks:number):string{
  return Number.isSafeInteger(kopecks)?(kopecks/100).toLocaleString('ru-RU',{maximumFractionDigits:2}):'—';
}
export function foreignReferral(hash:string,ownCode:string):boolean{
  const match=hash.match(/^#\/r\/([^/?#]+)\/?$/);
  if(!match)return false;
  try{return decodeURIComponent(match[1])!==ownCode;}catch{return true;}
}
export function isDispatchSearching(status:string):boolean{return status==='searching';}
