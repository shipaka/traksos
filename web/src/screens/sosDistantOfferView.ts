// Deliberately separate from the server bundle. Fail closed on unexpected DTOs.
const keys=['offerId','orderId','customerId','performerId','searchGeneration','revision','service',
  'pricingSnapshotId','callOutTotalKopecks','currency','offeredAt','expiresAt','arrivalFrom','arrivalTo','roadEtaMinutes'] as const;
const services=['electric','air','autonomy','tyre','hydraulics','diag','tow'];
const id=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,k:readonly string[])=>Object.keys(v).length===k.length&&k.every(x=>Object.hasOwn(v,x));
const date=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(v)&&
  Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v;
const integer=(v:unknown,min:number):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
export interface DistantOfferView {
  offerId:string;orderId:string;customerId:string;performerId:string;searchGeneration:string;
  revision:number;service:string;pricingSnapshotId:string;callOutTotalKopecks:number;currency:'RUB';
  offeredAt:string;expiresAt:string;arrivalFrom:string;arrivalTo:string;roadEtaMinutes:number|null;
}
export function decodeDistantOffers(raw:unknown,orderId:string,customerId:string,now:number){
  if(!id(orderId)||!id(customerId)||!Number.isFinite(now)||!obj(raw)||
    !exact(raw,['offers','acceptedIntent'])||typeof raw.acceptedIntent!=='boolean'||
    !Array.isArray(raw.offers)||raw.offers.length>100||(raw.acceptedIntent&&raw.offers.length>0))return null;
  const seen=new Set<string>(),offers:DistantOfferView[]=[];
  for(const row of raw.offers){
    if(!obj(row)||!exact(row,keys)||!id(row.offerId)||seen.has(row.offerId)||
      row.orderId!==orderId||row.customerId!==customerId||!id(row.performerId)||row.performerId===customerId||
      !id(row.pricingSnapshotId)||typeof row.searchGeneration!=='string'||!/^[1-9][0-9]{0,18}$/.test(row.searchGeneration)||
      !integer(row.revision,1)||typeof row.service!=='string'||!services.includes(row.service)||
      !integer(row.callOutTotalKopecks,0)||row.currency!=='RUB'||
      !date(row.offeredAt)||!date(row.expiresAt)||!date(row.arrivalFrom)||!date(row.arrivalTo)||
      !(row.offeredAt<row.expiresAt&&row.expiresAt<=row.arrivalFrom&&row.arrivalFrom<row.arrivalTo)||
      !(row.roadEtaMinutes===null||integer(row.roadEtaMinutes,1)))return null;
    seen.add(row.offerId);
    if(Date.parse(row.offeredAt)<=now&&now<Date.parse(row.expiresAt))offers.push(row as unknown as DistantOfferView);
  }
  if(new Set(offers.map(o=>o.searchGeneration)).size>1||new Set(offers.map(o=>o.service)).size>1)return null;
  return {offers,acceptedIntent:raw.acceptedIntent};
}
export function decodeDistantReceipt(raw:unknown,decision:'accept'|'decline'){
  if(!obj(raw)||!exact(raw,['kind','decidedAt','replayed'])||
    raw.kind!==(decision==='accept'?'accepted_intent':'declined_intent')||
    !date(raw.decidedAt)||typeof raw.replayed!=='boolean')return null;
  return {kind:raw.kind,decidedAt:raw.decidedAt,replayed:raw.replayed};
}
export function formatDistantPrice(kopecks:number){
  if(!integer(kopecks,0))return '—';
  const n=BigInt(kopecks);
  return (n/100n).toLocaleString('ru-RU')+','+(n%100n).toString().padStart(2,'0')+' ₽';
}
