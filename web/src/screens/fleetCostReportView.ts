import {decodeCostDistance,type CostDistanceView} from './fleetCostVehicleAnalytics.ts';
// View contract for the currently supported order-ledger-only report.
export type CostWindow={from:string;toExclusive:string};
export type CostRequest={vehicleIds:string[];periods:[CostWindow,CostWindow]};
export type PostedMovement={operationId:string;date:string;amountKopecks:string};
export type CostVehicle={vehicleId:string;observedKopecks:string;movements:PostedMovement[]};
export type CostPeriod={period:CostWindow;vehicles:CostVehicle[]};
export type CostReport={periods:[CostPeriod,CostPeriod];distance?:CostDistanceView};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const money=(x:unknown):x is string=>typeof x==='string'&&/^(0|-?[1-9]\d{0,39})$/.test(x);
const day=(x:unknown):number=>{
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x))return NaN;
  const n=Date.parse(x+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===x?n/86400000:NaN;
};
export function validCostRequest(r:CostRequest,allowed:readonly string[]){
  if(r.vehicleIds.length<1||r.vehicleIds.length>100||new Set(r.vehicleIds).size!==r.vehicleIds.length||
     !r.vehicleIds.every(id=>uuid(id)&&allowed.includes(id)))return false;
  const [a,b]=r.periods;
  const af=day(a.from),at=day(a.toExclusive),bf=day(b.from),bt=day(b.toExclusive);
  return at-af>=1&&at-af<=366&&at-af===bt-bf&&at<=bf;
}
export function formatCostKopecks(x:string){
  if(!money(x))throw Error('invalid money');
  const n=BigInt(x),abs=n<0n?-n:n;
  return (n<0n?'−':'')+(abs/100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,' ')+','+
    (abs%100n).toString().padStart(2,'0')+' ₽';
}
// Deliberately refuse broader sources or complete totals until their semantics are
// separately reviewed. Never display raw upstream records or an unknown scope.
export function decodeCostReport(raw:unknown,request:CostRequest,ownerId:string):CostReport|null{
  if(!uuid(ownerId)||!validCostRequest(request,request.vehicleIds)||!obj(raw)||
     raw.rejectedRows!==0||raw.conflictingOperations!==0||
     !Array.isArray(raw.periods)||raw.periods.length!==2)return null;
  const seen=new Set<string>();const periods:CostPeriod[]=[];
  for(let i=0;i<2;i++){
    const p:unknown=raw.periods[i],expected=request.periods[i];
    if(!obj(p)||!obj(p.period)||p.period.from!==expected.from||p.period.toExclusive!==expected.toExclusive||
      p.period.actualCoverage!=='partial'||p.period.outstandingCoverage!=='unavailable'||
      !obj(p.coverage)||p.coverage.actual!=='partial'||p.coverage.outstanding!=='unavailable'||
      !Array.isArray(p.vehicles)||p.vehicles.length!==request.vehicleIds.length)return null;
    const vehicles:CostVehicle[]=[];const ids=new Set<string>();
    for(const v of p.vehicles){
      if(!obj(v)||!uuid(v.vehicleId)||!request.vehicleIds.includes(v.vehicleId)||ids.has(v.vehicleId)||
        !money(v.actualObservedKopecks)||v.actualTotalKopecks!==null||
        v.outstandingTotalKopecks!==null||v.outstandingObservedKopecks!=='0'||
        !Array.isArray(v.breakdown)||v.breakdown.length>1)return null;
      ids.add(v.vehicleId);
      const movements:PostedMovement[]=[];let total=0n;
      for(const category of v.breakdown){
        if(!obj(category)||category.category!=='order_payment'||category.actualTotalKopecks!==null||
          category.outstandingTotalKopecks!==null||category.outstandingObservedKopecks!=='0'||
          !money(category.actualObservedKopecks)||!Array.isArray(category.details)||
          category.details.length<1||category.details.length>10000-seen.size)return null;
        for(const d of category.details){
          if(!obj(d)||d.source!=='ledger_entries'||typeof d.operationId!=='string'||!/^[a-zA-Z0-9_-]{1,160}$/.test(d.operationId)||seen.has(d.operationId)||
            d.payerId!==ownerId||d.vehicleId!==v.vehicleId||d.category!=='order_payment'||
            d.kind!=='actual'||typeof d.date!=='string'||!(day(d.date)>=day(expected.from)&&day(d.date)<day(expected.toExclusive))||
            !money(d.amountKopecks)||d.amountKopecks==='0')return null;
          seen.add(d.operationId);total+=BigInt(d.amountKopecks);
          movements.push({operationId:d.operationId,date:d.date,amountKopecks:d.amountKopecks});
        }
        if(total!==BigInt(category.actualObservedKopecks))return null;
      }
      if(total!==BigInt(v.actualObservedKopecks))return null;
      vehicles.push({vehicleId:v.vehicleId,observedKopecks:v.actualObservedKopecks,movements});
    }
    periods.push({period:{...expected},vehicles});
  }
  if(raw.distance===null)return {periods:[periods[0],periods[1]]};
  const distance=decodeCostDistance(raw.distance,request);if(!distance)return null;
  return {periods:[periods[0],periods[1]],distance};
}
