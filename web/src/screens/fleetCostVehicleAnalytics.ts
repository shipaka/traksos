import type {CostPeriod,CostReport,CostRequest} from './fleetCostReportView.ts';
type DistanceVehicle={vehicleId:string;distanceMetres:string|null};
export type CostDistanceView={periods:[{vehicles:DistanceVehicle[]},{vehicles:DistanceVehicle[]}]};
const obj=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const unsigned=(x:unknown):x is string=>typeof x==='string'&&/^(0|[1-9][0-9]{0,29})$/.test(x);
const signed=(x:unknown):x is string=>typeof x==='string'&&/^(0|-?[1-9][0-9]{0,39})$/.test(x);
/** Only the existing exact-period distance projection is accepted. The
 * current financial source is partial, so the complete-cost rate MUST be null. */
export function decodeCostDistance(raw:unknown,request:CostRequest):CostDistanceView|null{
  if(!obj(raw)||raw.rejectedRows!==0||raw.conflictingDistances!==0||
    !Array.isArray(raw.periods)||raw.periods.length!==2)return null;
  const periods:CostDistanceView['periods'][number][]=[];
  for(let i=0;i<2;i++){
    const p=raw.periods[i],expected=request.periods[i];
    if(!obj(p)||p.from!==expected.from||p.toExclusive!==expected.toExclusive||
      !Array.isArray(p.vehicles)||p.vehicles.length!==request.vehicleIds.length)return null;
    const seen=new Set<string>(),vehicles:DistanceVehicle[]=[];
    for(const v of p.vehicles){
      if(!obj(v)||typeof v.vehicleId!=='string'||!request.vehicleIds.includes(v.vehicleId)||seen.has(v.vehicleId)||
        !(v.distanceMetres===null||unsigned(v.distanceMetres))||v.actualKopecksPerKm!==null)return null;
      seen.add(v.vehicleId);vehicles.push({vehicleId:v.vehicleId,distanceMetres:v.distanceMetres});
    }
    periods.push({vehicles});
  }
  return {periods:[periods[0],periods[1]]};
}
export function observedRateKopecks(amount:string,metres:string|null):string|null{
  if(!signed(amount)||!unsigned(metres)||metres==='0')return null;
  const n=BigInt(amount)*1000n,d=BigInt(metres),absolute=n<0n?-n:n;
  // Half away from zero, same rule as existing server normalization.
  const rounded=(absolute*2n+d)/(2n*d),result=(n<0n?-rounded:rounded).toString();
  return signed(result)?result:null;
}
export function observedVehicleMetrics(report:CostReport,index:0|1,vehicleId:string){
  const v=report.periods[index].vehicles.find(v=>v.vehicleId===vehicleId);
  const metres=report.distance?.periods[index].vehicles.find(v=>v.vehicleId===vehicleId)?.distanceMetres??null;
  // Empty partial evidence is unknown, even when aggregate happens to be zero.
  const observed=v?.movements.length&&signed(v.observedKopecks)?v.observedKopecks:null;
  return {vehicleId,observedKopecks:observed,distanceMetres:metres,
    observedKopecksPerKm:observed===null?null:observedRateKopecks(observed,metres)};
}
export type AnalyticsMetric='observedKopecks'|'observedKopecksPerKm';
export function sortObservedVehicles(report:CostReport,index:0|1,metric:AnalyticsMetric){
  const rows=report.periods[index].vehicles.map(v=>observedVehicleMetrics(report,index,v.vehicleId));
  return {rows:rows.filter(r=>r[metric]!==null).sort((a,b)=>{
    const x=BigInt(a[metric]!),y=BigInt(b[metric]!);
    return x>y?-1:x<y?1:a.vehicleId.localeCompare(b.vehicleId);
  }),unavailable:rows.filter(r=>r[metric]===null).map(r=>r.vehicleId)};
}
export function observedRateDelta(report:CostReport,vehicleId:string):string|null{
  const a=observedVehicleMetrics(report,0,vehicleId).observedKopecksPerKm;
  const b=observedVehicleMetrics(report,1,vehicleId).observedKopecksPerKm;
  if(a===null||b===null)return null;
  const d=(BigInt(b)-BigInt(a)).toString();return signed(d)?d:null;
}
export function formatVerifiedKilometres(metres:string){
  if(!unsigned(metres))throw Error('invalid verified distance');
  const n=BigInt(metres),whole=(n/1000n).toString().replace(/\B(?=(\d{3})+(?!\d))/g,' ');
  const fraction=(n%1000n).toString().padStart(3,'0').replace(/0+$/,'');
  return whole+(fraction?','+fraction:'')+' км';
}
