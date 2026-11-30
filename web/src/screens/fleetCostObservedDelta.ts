import type {CostReport} from './fleetCostReportView.ts';
const money=/^(0|-?[1-9]\d{0,39})$/;
// A difference between observed postings, not a change in total expenses.
// Missing postings are unknown coverage, never substituted with zero.
export function fleetCostObservedDelta(report:CostReport,vehicleId:string):string|null{
  const a=report.periods[0].vehicles.find(v=>v.vehicleId===vehicleId);
  const b=report.periods[1].vehicles.find(v=>v.vehicleId===vehicleId);
  if(!a||!b||!a.movements.length||!b.movements.length||
    !money.test(a.observedKopecks)||!money.test(b.observedKopecks))return null;
  const delta=(BigInt(b.observedKopecks)-BigInt(a.observedKopecks)).toString();
  return money.test(delta)?delta:null;
}
