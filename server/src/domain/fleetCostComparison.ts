// Read-only projection of already verified, payer-scoped canonical evidence.
// No payment/ledger writes. Calendar dates are supplied in Moscow local time.
// Outstanding amounts are snapshots at the exclusive end of each period, NOT flows.
export type Coverage = 'complete' | 'partial' | 'unavailable';
export type Period = { from: string; toExclusive: string; actualCoverage: Coverage; outstandingCoverage: Coverage };
export type Evidence = {
  source: string; operationId: string; payerId: string; vehicleId: string;
  category: string; date: string; kind: 'actual' | 'outstanding';
  amountKopecks: string;
};
const day = (s: string): number => {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw Error('invalid calendar date');
  const t = Date.parse(s + 'T00:00:00Z');
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== s) throw Error('invalid calendar date');
  return t / 86400000;
};
const validCoverage = (c: Coverage) => ['complete','partial','unavailable'].includes(c);
const nonempty = (s: string) => typeof s === 'string' && s.length > 0 && s === s.trim();
type Totals = { actual: bigint; outstanding: bigint; details: Evidence[] };
const empty = (): Totals => ({actual:0n,outstanding:0n,details:[]});
export function compareFleetCosts(input: {
  payerId: string; permittedVehicleIds: readonly string[];
  periods: readonly [Period, Period]; evidence: readonly Evidence[];
}) {
  if (!input || typeof input !== 'object') throw Error('invalid comparison input');
  const {payerId, permittedVehicleIds, periods, evidence} = input;
  if (!Array.isArray(permittedVehicleIds) || !Array.isArray(periods) || periods.length !== 2 ||
      !periods.every(p => p && typeof p === 'object' && !Array.isArray(p)) || !Array.isArray(evidence))
    throw Error('invalid comparison input');
  const [a,b] = periods;
  if (!nonempty(payerId) || permittedVehicleIds.some(v => !nonempty(v)) ||
      new Set(permittedVehicleIds).size !== permittedVehicleIds.length) throw Error('invalid scope');
  const ranges = periods.map(p => ({from:day(p.from),to:day(p.toExclusive)}));
  if (ranges[0].to <= ranges[0].from || ranges[1].to <= ranges[1].from ||
      ranges[0].to-ranges[0].from !== ranges[1].to-ranges[1].from ||
      ranges[0].to > ranges[1].from ||
      !periods.every(p=>validCoverage(p.actualCoverage)&&validCoverage(p.outstandingCoverage)))
    throw Error('periods must be ordered, disjoint, equal-duration calendar windows');
  const allowed = new Set(permittedVehicleIds);
  const coverage = [a,b].map(p=>({actual:p.actualCoverage,outstanding:p.outstandingCoverage}));
  let rejectedRows=0;
  const downgrade = (i: number,k: Evidence['kind']) => {
    if(coverage[i][k]==='complete') coverage[i][k]='partial';
  };
  const reject = () => {
    rejectedRows++;
    for(let j=0;j<2;j++) for(const k of ['actual','outstanding'] as const) downgrade(j,k);
  };
  const seen=new Map<string,{row:Evidence; i:number; fingerprint:string; conflict:boolean}>();
  for(const row of evidence) {
    // A foreign/malformed record cannot be exposed as a detail or contribute to totals.
    if (!row || typeof row !== 'object' || Array.isArray(row)) { reject(); continue; }
    const kind=row.kind;
    let i=-1;
    try {
      const d=day(row.date);
      i=ranges.findIndex(p=>kind==='outstanding'?d===p.to:d>=p.from&&d<p.to);
    } catch { /* invalid date is incomplete evidence */ }
    if (i<0 || (kind!=='actual'&&kind!=='outstanding') || row.payerId!==payerId ||
        !allowed.has(row.vehicleId) || !nonempty(row.source) || !nonempty(row.operationId) ||
        !nonempty(row.category) || typeof row.amountKopecks !== 'string' || !/^(0|-?[1-9]\d{0,29})$/.test(row.amountKopecks) ||
        (kind==='outstanding'&&row.amountKopecks.startsWith('-'))) {
      reject();
      continue;
    }
    // Actual movement IDs are globally unique per canonical source; an obligation
    // may legitimately appear in both end-of-period snapshots.
    const key=JSON.stringify([kind,row.source,row.operationId,kind==='outstanding'?i:null]);
    const fingerprint=JSON.stringify([row.vehicleId,row.category,row.date,row.amountKopecks]);
    const prior=seen.get(key);
    if(prior) {
      if(prior.fingerprint!==fingerprint) {
        prior.conflict=true;
        downgrade(prior.i,kind); downgrade(i,kind);
      }
    } else seen.set(key,{row,i,fingerprint,conflict:false});
  }
  const result=periods.map((period,i)=>{
    const byVehicle=new Map(permittedVehicleIds.map(id=>[id,new Map<string,Totals>()]));
    for(const item of seen.values()) {
      if(item.i!==i||item.conflict) continue;
      const r=item.row;
      const categories=byVehicle.get(r.vehicleId)!;
      const totals=categories.get(r.category)??empty();
      totals[r.kind]+=BigInt(r.amountKopecks);
      // Explicit allowlist: never forward extra properties from an upstream record.
      totals.details.push({source:r.source,operationId:r.operationId,payerId:r.payerId,
        vehicleId:r.vehicleId,category:r.category,date:r.date,kind:r.kind,amountKopecks:r.amountKopecks});
      categories.set(r.category,totals);
    }
    const amount=(v:bigint,k:Evidence['kind'])=>coverage[i][k]==='complete'?v.toString():null;
    return {period:{from:period.from,toExclusive:period.toExclusive,actualCoverage:period.actualCoverage,outstandingCoverage:period.outstandingCoverage},coverage:coverage[i],vehicles:[...byVehicle].map(([vehicleId,categories])=>{
      let actual=0n,outstanding=0n;
      const breakdown=[...categories].sort(([x],[y])=>x<y?-1:x>y?1:0).map(([category,t])=>{
        actual+=t.actual; outstanding+=t.outstanding;
        return {category,actualObservedKopecks:t.actual.toString(),outstandingObservedKopecks:t.outstanding.toString(),
          actualTotalKopecks:amount(t.actual,'actual'),outstandingTotalKopecks:amount(t.outstanding,'outstanding'),details:t.details};
      });
      return {vehicleId,actualObservedKopecks:actual.toString(),outstandingObservedKopecks:outstanding.toString(),
        actualTotalKopecks:amount(actual,'actual'),outstandingTotalKopecks:amount(outstanding,'outstanding'),breakdown};
    })};
  });
  return {periods:result,rejectedRows,conflictingOperations:[...seen.values()].filter(x=>x.conflict).length};
}
