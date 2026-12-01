// P11-06, no network or persistent storage. Decode only the authorized
// server projection, not raw ledger/odometer rows. Parent owns live session.
export type MileageWindow={from:string;toExclusive:string};
export type MileageRequest={vehicleIds:string[];periods:[MileageWindow,MileageWindow]};
const reasonLabels={
  missing_odometer:'Нет подтверждённого пробега за период',
  unconfirmed_odometer:'Показания не подтверждены',
  boundary_mismatch:'Показания не совпадают с границами периода',
  invalid_odometer:'Некорректные показания одометра',
  odometer_discontinuity:'Неподтверждённая непрерывность одометра',
  nonpositive_distance:'Нет положительного прироста пробега',
  incomplete_expenses:'Неполные сведения о расходах',
  unconfirmed_expenses:'Расходы не подтверждены',
  invalid_expense:'Некорректные сведения о расходах',
  duplicate_allocation:'Обнаружено повторное учётное движение',
  negative_net_expense:'Отрицательный итог расходов',
} as const;
type Reason=keyof typeof reasonLabels;
type Coverage='complete'|'partial'|'unavailable';
type PostedRegister={count:number;grossKopecks:string|null;refundKopecks:string|null};
export type PostedObservation={technicalOrders:PostedRegister;workshop:PostedRegister};
type Row={vehicleId:string;posted?:PostedObservation;distanceKm:number|null;repairCostKopecks:number|null;
  kopecksPer1000Km:number|null;included:boolean;reasons:Reason[];distance:Coverage;expenses:Coverage};
type Period={calendar:MileageWindow;rows:Row[];complete:boolean;includedCount:number;
  selectedCount:number;includedCostKopecks:number;includedDistanceKm:number;kopecksPer1000Km:number|null};
export type MileageView={asOf:string;periods:[Period,Period]};
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const nat=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const nullable=(x:unknown):x is number|null=>x===null||nat(x);
const moneyText=(x:unknown):x is string=>typeof x==='string'&&/^(0|[1-9]\\d{0,29})$/.test(x);
function decodeRegister(x:unknown):PostedRegister|null{
  if(!obj(x)||Object.keys(x).length!==3||!nat(x.count)||x.count>10000)return null;
  if(x.count===0)return x.grossKopecks===null&&x.refundKopecks===null?{count:0,grossKopecks:null,refundKopecks:null}:null;
  if(!moneyText(x.grossKopecks)||!moneyText(x.refundKopecks)||BigInt(x.grossKopecks)+BigInt(x.refundKopecks)===0n)return null;
  return {count:x.count,grossKopecks:x.grossKopecks,refundKopecks:x.refundKopecks};
}
export function formatPostedMoney(s:string){
  if(!moneyText(s))throw Error('invalid posted money');const n=BigInt(s);
  return (n/100n).toString().replace(/\\B(?=(\\d{3})+(?!\\d))/g,' ')+','+(n%100n).toString().padStart(2,'0')+' ₽';
}
const coverage=(x:unknown):x is Coverage=>x==='complete'||x==='partial'||x==='unavailable';
const reason=(x:unknown):x is Reason=>typeof x==='string'&&Object.hasOwn(reasonLabels,x);
const instant=(x:unknown):x is string=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x;
function day(x:unknown){
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x)||x<'2015-01-01')return NaN;
  const n=Date.parse(x+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===x?n/86400000:NaN;
}
export function validMileageRequest(r:MileageRequest,allowed:readonly string[]){
  if(!Array.isArray(r.vehicleIds)||r.vehicleIds.length<1||r.vehicleIds.length>100||
    new Set(r.vehicleIds).size!==r.vehicleIds.length||!r.vehicleIds.every(v=>uuid(v)&&allowed.includes(v))||
    !Array.isArray(r.periods)||r.periods.length!==2)return false;
  const [a,b]=r.periods,af=day(a.from),at=day(a.toExclusive),bf=day(b.from),bt=day(b.toExclusive);
  return at-af>=1&&at-af<=366&&at-af===bt-bf&&at<=bf;
}
export function mileageRequestKey(r:MileageRequest){
  return JSON.stringify([[...r.vehicleIds].sort(),r.periods.map(p=>[p.from,p.toExclusive])]);
}
const utc=(d:string)=>new Date(d+'T00:00:00+03:00').toISOString();
const rounded=(cost:bigint,km:bigint)=>(cost*2000n+km)/(km*2n);
export function formatMileageMoney(kopecks:number){
  if(!nat(kopecks))throw Error('invalid money');
  const n=BigInt(kopecks);
  return (n/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,' ')+','+
    (n%100n).toString().padStart(2,'0')+' ₽';
}
export const mileageReasonLabel=(r:Reason)=>reasonLabels[r];
export function decodeMileageReport(raw:unknown,r:MileageRequest,ownerId:string):MileageView|null{
  if(!uuid(ownerId)||!validMileageRequest(r,r.vehicleIds)||!obj(raw)||raw.ownerId!==ownerId||
    raw.currency!=='RUB'||!instant(raw.asOf)||!Array.isArray(raw.periods)||raw.periods.length!==2)return null;
  const periods:Period[]=[];
  for(let i=0;i<2;i++){
    const p:unknown=raw.periods[i],calendar=r.periods[i];
    if(!obj(p)||!obj(p.calendar)||p.calendar.from!==calendar.from||p.calendar.toExclusive!==calendar.toExclusive||
      !obj(p.report))return null;
    const t=p.report,from=utc(calendar.from),to=utc(calendar.toExclusive);
    if(t.currency!=='RUB'||t.asOf!==raw.asOf||to>raw.asOf||!obj(t.period)||t.period.from!==from||t.period.to!==to||
      !Array.isArray(t.rows)||t.rows.length!==r.vehicleIds.length||
      !Array.isArray(t.sourceCoverage)||t.sourceCoverage.length!==r.vehicleIds.length||!obj(t.fleet))return null;
    const scopes=new Map<string,{distance:Coverage;expenses:Coverage}>();
    for(const c of t.sourceCoverage){
      if(!obj(c)||!uuid(c.vehicleId)||!r.vehicleIds.includes(c.vehicleId)||scopes.has(c.vehicleId)||
        !coverage(c.distance)||!coverage(c.expenses))return null;
      scopes.set(c.vehicleId,{distance:c.distance,expenses:c.expenses});
    }
    const posted=new Map<string,PostedObservation>();
    if(t.postedObservations!==undefined){
      const p=t.postedObservations;
      if(!obj(p)||Object.keys(p).length!==4||p.coverage!=='partial'||p.bankVerified!==false||p.combinedTotalKopecks!==null||
        !Array.isArray(p.vehicles)||p.vehicles.length!==r.vehicleIds.length)return null;
      for(const row of p.vehicles){
        if(!obj(row)||Object.keys(row).length!==3||!uuid(row.vehicleId)||!scopes.has(row.vehicleId)||posted.has(row.vehicleId)||
          scopes.get(row.vehicleId)!.expenses!=='partial')return null;
        const technicalOrders=decodeRegister(row.technicalOrders),workshop=decodeRegister(row.workshop);
        if(!technicalOrders||!workshop)return null;
        posted.set(row.vehicleId,{technicalOrders,workshop});
      }
    }
    const rows:Row[]=[],seen=new Set<string>();
    let km=0n,cost=0n,count=0;
    for(const v of t.rows){
      if(!obj(v)||!uuid(v.vehicleId)||!scopes.has(v.vehicleId)||seen.has(v.vehicleId)||
        !nullable(v.distanceKm)||v.distanceKm===0||!nullable(v.repairCostKopecks)||!nullable(v.kopecksPer1000Km)||
        typeof v.included!=='boolean'||!Array.isArray(v.reasons)||!v.reasons.every(reason)||
        new Set(v.reasons).size!==v.reasons.length)return null;
      const c=scopes.get(v.vehicleId)!;
      if((c.distance!=='complete'&&v.distanceKm!==null)||(c.expenses!=='complete'&&v.repairCostKopecks!==null))return null;
      if(v.included){
        if(v.reasons.length||v.distanceKm===null||v.repairCostKopecks===null||v.kopecksPer1000Km===null||
          rounded(BigInt(v.repairCostKopecks),BigInt(v.distanceKm))!==BigInt(v.kopecksPer1000Km))return null;
        km+=BigInt(v.distanceKm);cost+=BigInt(v.repairCostKopecks);count++;
      }else if(!v.reasons.length||v.kopecksPer1000Km!==null||(v.distanceKm!==null&&v.repairCostKopecks!==null))return null;
      seen.add(v.vehicleId);
      rows.push({vehicleId:v.vehicleId,distanceKm:v.distanceKm,repairCostKopecks:v.repairCostKopecks,
        kopecksPer1000Km:v.kopecksPer1000Km,included:v.included,reasons:[...v.reasons] as Reason[],...c,
        ...(posted.has(v.vehicleId)?{posted:posted.get(v.vehicleId)!}:{})});
    }
    const f=t.fleet,complete=count===rows.length;
    if(f.selectedCount!==rows.length||f.includedCount!==count||f.excludedCount!==rows.length-count||
      f.complete!==complete||!nat(f.includedCostKopecks)||BigInt(f.includedCostKopecks)!==cost||
      !nat(f.includedDistanceKm)||BigInt(f.includedDistanceKm)!==km||!nullable(f.kopecksPer1000Km)||
      (km===0n?f.kopecksPer1000Km!==null:f.kopecksPer1000Km===null||BigInt(f.kopecksPer1000Km)!==rounded(cost,km)))return null;
    periods.push({calendar:{...calendar},rows,complete,includedCount:count,selectedCount:rows.length,
      includedCostKopecks:f.includedCostKopecks,includedDistanceKm:f.includedDistanceKm,
      kopecksPer1000Km:f.kopecksPer1000Km});
  }
  return {asOf:raw.asOf,periods:[periods[0],periods[1]]};
}
// Do not compare different coverage samples even if both have a numeric rate.
export function mileageDelta(view:MileageView):number|null{
  const [a,b]=view.periods;
  if(!a.complete||!b.complete||a.kopecksPer1000Km===null||b.kopecksPer1000Km===null)return null;
  return b.kopecksPer1000Km-a.kopecksPer1000Km;
}
