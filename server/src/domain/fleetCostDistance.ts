import type { compareFleetCosts } from './fleetCostComparison.ts';

// Internal projection only. The caller must enforce the existing live payer ACL
// and independently verify exact-period distance and completeness (no interpolation).
export type VerifiedDistance = {
  payerId: string; vehicleId: string; from: string; toExclusive: string;
  coverage: 'complete' | 'partial' | 'unavailable'; metres: string | null;
};
type Report = ReturnType<typeof compareFleetCosts>;
const unsigned = (v: unknown): v is string => typeof v === 'string' && /^(0|[1-9]\d{0,29})$/.test(v);
const signed = (v: unknown): v is string => typeof v === 'string' && /^(0|-?[1-9]\d{0,29})$/.test(v);
const key = (from: string, to: string, id: string) => JSON.stringify([from,to,id]);

// Round half away from zero to a whole kopeck per kilometre.
function rate(amount: string, metres: string): string {
  const n=BigInt(amount)*1000n, d=BigInt(metres);
  const absolute=n<0n?-n:n;
  const rounded=(absolute*2n+d)/(2n*d);
  return (n<0n?-rounded:rounded).toString();
}

export function normalizeFleetCostByDistance(payerId: string, report: Report, evidence: readonly VerifiedDistance[]) {
  if(typeof payerId!=='string'||!payerId||payerId!==payerId.trim()||!Array.isArray(evidence))
    throw Error('invalid distance input');
  const allowed=new Set(report.periods.flatMap(p=>p.vehicles.map(v=>key(p.period.from,p.period.toExclusive,v.vehicleId))));
  const seen=new Map<string,{coverage:VerifiedDistance['coverage']; metres:string|null; conflict:boolean}>();
  let rejectedRows=0;
  for(const row of evidence) {
    if(!row||typeof row!=='object'||Array.isArray(row)||row.payerId!==payerId||
      typeof row.vehicleId!=='string'||typeof row.from!=='string'||typeof row.toExclusive!=='string'||
      !['complete','partial','unavailable'].includes(row.coverage)||
      (row.coverage==='complete'?!unsigned(row.metres):row.metres!==null&&!unsigned(row.metres))) {
      rejectedRows++; continue;
    }
    const k=key(row.from,row.toExclusive,row.vehicleId);
    if(!allowed.has(k)) {rejectedRows++; continue;}
    const previous=seen.get(k);
    if(previous) {
      if(previous.coverage!==row.coverage||previous.metres!==row.metres) previous.conflict=true;
    } else seen.set(k,{coverage:row.coverage,metres:row.metres,conflict:false});
  }
  return {
    rejectedRows,
    conflictingDistances:[...seen.values()].filter(v=>v.conflict).length,
    periods:report.periods.map(p=>({
      from:p.period.from,toExclusive:p.period.toExclusive,
      vehicles:p.vehicles.map(v=>{
        const record=seen.get(key(p.period.from,p.period.toExclusive,v.vehicleId));
        const distanceMetres=rejectedRows===0&&record&&!record.conflict&&record.coverage==='complete'&&unsigned(record.metres)
          ? record.metres:null;
        const actualKopecksPerKm=p.coverage.actual==='complete'&&signed(v.actualTotalKopecks)&&distanceMetres!==null&&distanceMetres!=='0'
          ? rate(v.actualTotalKopecks,distanceMetres):null;
        return {vehicleId:v.vehicleId,distanceMetres,actualKopecksPerKm};
      })
    }))
  };
}
