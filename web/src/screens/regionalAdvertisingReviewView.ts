export type RegionalAdvertisingScope={regionId:string;service:string;from:string;to:string};
export type RegionalAdvertisingView={methodology:'regional-advertising-review-v1';releaseId:string;
  scope:RegionalAdvertisingScope;expiresAt:string;recommendation:'review_spend_and_coverage'|'no_joint_signal'};
export type RegionalAdvertisingCapability={scopeKey:string;sessionToken:string;releaseId:string;scope:RegionalAdvertisingScope};
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9][a-z0-9:_-]{0,63}$/.test(v)&&v!=='unknown';
const utc=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v;
function exact(v:unknown,keys:readonly string[]):v is Record<string,unknown>{
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
}
export function decodeRegionalAdvertising(raw:unknown,cap:Pick<RegionalAdvertisingCapability,'releaseId'|'scope'>,now:number):
  RegionalAdvertisingView|{status:'unavailable'}{
  if(exact(raw,['status'])&&raw.status==='unavailable')return {status:'unavailable'};
  if(!exact(raw,['methodology','releaseId','scope','expiresAt','recommendation'])||
    raw.methodology!=='regional-advertising-review-v1'||!id(raw.releaseId)||raw.releaseId!==cap.releaseId||
    !utc(raw.expiresAt)||!Number.isFinite(now)||Date.parse(raw.expiresAt)<=now||
    (raw.recommendation!=='review_spend_and_coverage'&&raw.recommendation!=='no_joint_signal'))
    throw Error('Invalid regional advisory');
  const s=raw.scope;
  if(!exact(s,['regionId','service','from','to'])||!id(s.regionId)||!id(s.service)||!utc(s.from)||!utc(s.to)||
    Date.parse(s.to)<=Date.parse(s.from)||Date.parse(s.to)>now||Date.parse(s.to)-Date.parse(s.from)>30*86400000||
    Date.parse(raw.expiresAt)-Date.parse(s.to)>31*86400000||
    s.regionId!==cap.scope.regionId||s.service!==cap.scope.service||s.from!==cap.scope.from||s.to!==cap.scope.to)
    throw Error('Invalid regional advisory scope');
  return {methodology:raw.methodology,releaseId:raw.releaseId,scope:{regionId:s.regionId,service:s.service,from:s.from,to:s.to},
    expiresAt:raw.expiresAt,recommendation:raw.recommendation};
}
export function regionalAdvertisingCanApply(x:{requestGeneration:number;currentGeneration:number;
  requestToken:string;currentToken:string|null;authorized:boolean;foreground:boolean;online:boolean}){
  return x.authorized&&x.foreground&&x.online&&!!x.requestToken&&x.requestToken===x.currentToken&&
    x.requestGeneration===x.currentGeneration;
}
export function regionalAdvertisingCurrent(report:RegionalAdvertisingView,now:number){
  return Number.isFinite(now)&&Date.parse(report.expiresAt)>now;
}
export const REGIONAL_ADVERTISING_LABELS={
  review_spend_and_coverage:'Проверить рекламные расходы и доступность исполнителей',
  no_joint_signal:'Совместный сигнал не выявлен — достаточность исполнителей не доказана',
} as const;
