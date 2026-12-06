export const zones={spb:[['spb','Санкт-Петербург, в пределах КАД']],lo:[['kad30','До 30 км за КАД'],['gat','Гатчина'],['tos','Тосно'],['vyb','Выборг'],['lug','Луга'],['kir','Кириши'],['ust','Усть-Луга']]} as const;
export type Site={regionId:'spb'|'lo';zoneId:string;address:string;tier:'eco'|'comfort'|'pro'};
type Tariff={zoneId:string;zoneName:string;km:number;roadKm:number;base:number;road:number;callOut:number;hour:number|null;night:boolean;group:false};
type Snapshot={site:Site;service:string;startsAt:string;currency:'RUB';unit:'kopecks';tariff:Tariff;feePct:number;clientFee:number;callOutWithFee:number;preliminary:true;includesWork:false;includesParts:false;financialConsent:false};
export type Quote={kind:'planned_estimate'|'planned_estimate_ack';reservationId:string;quoteId:string;version:number;snapshot:Snapshot;financialConsent:false;bookingConfirmed:false;orderCreated:false;acknowledged?:true};
type Expected={id:string;version:number;service:string;startsAt:string};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const money=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const finite=(x:unknown):x is number=>typeof x==='number'&&Number.isFinite(x)&&x>=0;
const fail=():never=>{throw Error('Расчёт не подтверждён сервером. Проверьте условия и повторите.');};
export function checkQuote(value:unknown,row:Expected,site:Site,prior?:Quote):Quote{
  if(!obj(value)||value.kind!==(prior?'planned_estimate_ack':'planned_estimate')||
    value.reservationId!==row.id||value.version!==row.version||typeof value.quoteId!=='string'||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.quoteId)||
    value.financialConsent!==false||value.bookingConfirmed!==false||value.orderCreated!==false||
    (prior&&(value.quoteId!==prior.quoteId||value.acknowledged!==true))||!obj(value.snapshot))return fail();
  const s=value.snapshot;
  if(!obj(s.site)||s.site.regionId!==site.regionId||s.site.zoneId!==site.zoneId||s.site.address!==site.address.trim()||s.site.tier!==site.tier||
    s.service!==row.service||typeof s.startsAt!=='string'||Date.parse(s.startsAt)!==Date.parse(row.startsAt)||
    s.currency!=='RUB'||s.unit!=='kopecks'||s.preliminary!==true||s.includesWork!==false||s.includesParts!==false||s.financialConsent!==false||
    !finite(s.feePct)||!money(s.clientFee)||s.clientFee>500000||!money(s.callOutWithFee)||!obj(s.tariff))return fail();
  const t=s.tariff;
  if(t.zoneId!==site.zoneId||typeof t.zoneName!=='string'||!finite(t.km)||!finite(t.roadKm)||!money(t.base)||!money(t.road)||
    !money(t.callOut)||(t.hour!==null&&!money(t.hour))||typeof t.night!=='boolean'||t.group!==false||s.callOutWithFee!==t.callOut+s.clientFee)return fail();
  const snapshot:Snapshot={site:{...site,address:site.address.trim()},service:row.service,startsAt:new Date(s.startsAt).toISOString(),
    currency:'RUB',unit:'kopecks',tariff:{zoneId:site.zoneId,zoneName:t.zoneName,km:t.km,roadKm:t.roadKm,base:t.base,road:t.road,callOut:t.callOut,hour:t.hour,night:t.night,group:false},
    feePct:s.feePct,clientFee:s.clientFee,callOutWithFee:s.callOutWithFee,preliminary:true,includesWork:false,includesParts:false,financialConsent:false};
  if(prior&&JSON.stringify(snapshot)!==JSON.stringify(prior.snapshot))return fail();
  return {kind:prior?'planned_estimate_ack':'planned_estimate',reservationId:row.id,quoteId:value.quoteId,version:row.version,snapshot,
    financialConsent:false,bookingConfirmed:false,orderCreated:false,...(prior?{acknowledged:true as const}:{})};
}
