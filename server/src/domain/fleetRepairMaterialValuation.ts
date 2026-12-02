import {z} from 'zod';
const uuid=z.string().uuid().refine(v=>v===v.toLowerCase());
const key=z.string().min(1).max(160).refine(v=>v===v.trim());
const ms=z.number().int().safe().nonnegative();
const revision=z.number().int().min(1).max(1000);
const quantity=z.number().int().min(1).max(1000000);
const money=z.string().regex(/^(0|[1-9][0-9]{0,29})$/);
const scope=z.object({organizationId:uuid,vehicleId:uuid,repairId:uuid}).strict();
const physicalLine=z.object({lineId:uuid,skuId:uuid,issueId:uuid,quantity}).strict();
const physical=z.object({scope,repairVersion:revision,confirmedAtMs:ms,lines:z.array(physicalLine).max(200),
  valuation:z.literal('not_calculated'),financialCoverage:z.literal('unavailable'),roadworthinessAssessed:z.literal(false)}).strict();
const financialLine=physicalLine.extend({canonicalLineId:key,netKopecks:money,currency:z.literal('RUB'),
  reconciledAtMs:ms}).strict();
const valuation=z.object({scope,repairVersion:revision,confirmedAtMs:ms,sourceRevision:key,policyRevision:key,
  asOfMs:ms,coverage:z.enum(['complete','partial','unavailable']),lines:z.array(financialLine).max(200)}).strict();
const context=z.object({scope,repairVersion:revision,asOfMs:ms,sourceRevision:key,policyRevision:key}).strict();
type Coverage='complete'|'partial'|'unavailable';
type Allocation={canonicalLineId:string;organizationId:string;vehicleId:string;repairId:string;
  mode:'internal';kind:'materials';currency:'RUB';netKopecks:string;reconciledAtMs:number};
const invalid=():never=>{throw Error('invalid_reconciled_material_valuation');};
const sameScope=(a:z.infer<typeof scope>,b:z.infer<typeof scope>)=>a.organizationId===b.organizationId&&
  a.vehicleId===b.vehicleId&&a.repairId===b.repairId;
const issueKey=(x:z.infer<typeof physicalLine>)=>JSON.stringify([x.skuId,x.issueId]);

// Structural bridge to P12-08's existing canonical cost line contract.
// Only call with independently authorized, reconciled, same-snapshot evidence.
// No price estimation, cost method, financial entitlement or ledger writes.
export function projectReconciledMaterialValuation(granted:unknown,physicalRaw:unknown,financialRaw:unknown){
  const c=context.safeParse(granted),p=physical.safeParse(physicalRaw),f=valuation.safeParse(financialRaw);
  if(!c.success||!p.success||!f.success)return invalid();
  const g=c.data,stock=p.data,finance=f.data;
  if(!sameScope(g.scope,stock.scope)||!sameScope(g.scope,finance.scope)||
    g.repairVersion!==stock.repairVersion||g.repairVersion!==finance.repairVersion||
    stock.confirmedAtMs!==finance.confirmedAtMs||stock.confirmedAtMs>g.asOfMs||
    finance.asOfMs!==g.asOfMs||finance.sourceRevision!==g.sourceRevision||
    finance.policyRevision!==g.policyRevision)return invalid();
  const expected=new Map<string,z.infer<typeof physicalLine>>(),issues=new Set<string>();
  for(const l of stock.lines){
    const i=issueKey(l);
    if(expected.has(l.lineId)||issues.has(i))return invalid();
    expected.set(l.lineId,l);issues.add(i);
  }
  const allocations:Allocation[]=[],usedPhysical=new Set<string>(),usedFinancial=new Set<string>();
  for(const l of finance.lines){
    const original=expected.get(l.lineId);
    if(!original||original.skuId!==l.skuId||original.issueId!==l.issueId||original.quantity!==l.quantity||
      usedPhysical.has(l.lineId)||usedFinancial.has(l.canonicalLineId)||
      l.reconciledAtMs<stock.confirmedAtMs||l.reconciledAtMs>g.asOfMs)return invalid();
    usedPhysical.add(l.lineId);usedFinancial.add(l.canonicalLineId);
    allocations.push({canonicalLineId:l.canonicalLineId,...g.scope,mode:'internal',kind:'materials',
      currency:'RUB',netKopecks:l.netKopecks,reconciledAtMs:l.reconciledAtMs});
  }
  if(finance.coverage==='unavailable'&&allocations.length)return invalid();
  if(finance.coverage==='complete'&&usedPhysical.size!==expected.size)return invalid();
  // Partial amounts are deliberately withheld: they are not the total
  // material cost of the repair. A confirmed zero requires full coverage.
  const coverage:Coverage=finance.coverage;
  const lines=coverage==='complete'?allocations.sort((a,b)=>a.canonicalLineId.localeCompare(b.canonicalLineId)):[];
  return {cost:{coverage,lineIds:lines.map(l=>l.canonicalLineId)},lines,
    totalNetKopecks:coverage==='complete'?lines.reduce((n,l)=>n+BigInt(l.netKopecks),0n).toString():null};
}
