import type {Queryable} from '../db/index.ts';
import {repairMileageScopeSchema,type RepairMileageScope,type RepairMileageSnapshot} from './fleetRepairMileageEvidence.ts';
import type {MileageSource,MileageAuthority} from './fleetRepairMileageReport.ts';
import type {FleetCostMileageExtension} from '../http/fleetCostRoutes.ts';
import {readFleetOdometerWindow} from './fleetOdometerEvidence.ts';

// Existing financial registers only. No new ledger, accounting assertion,
// estimate, booking total or inferred bank settlement. These are broad
// technical-service postings, not a pure repair cost classification.
type Posting={id:string;vehicleId:string;payerId:string;kind:string;amountKopecks:string;postedAt:string};
type Register={count:number;grossKopecks:string|null;refundKopecks:string|null};
const empty=():Register=>({count:0,grossKopecks:null,refundKopecks:null});
const MAX=10000;
// SQL emits UTC milliseconds. Truncation preserves half-open membership
// because the report's two boundaries are themselves millisecond-aligned.
function canonicalInstant(v:unknown):v is string{
  if(typeof v!=='string')return false;
  const ms=Date.parse(v);
  return Number.isFinite(ms)&&new Date(ms).toISOString()===v;
}
function aggregate(rows:Posting[],scope:RepairMileageScope,paymentKind:string){
  if(rows.length>MAX)throw Error('posted_repair_evidence_limit');
  const vehicles=new Set(scope.vehicles.map(v=>v.vehicleId)),seen=new Set<string>();
  const totals=new Map<string,{count:number;gross:bigint;refund:bigint}>();
  for(const row of rows){
    if(!row||!canonicalInstant(row.postedAt)||row.postedAt<scope.period.from||row.postedAt>=scope.period.to||
      row.payerId!==scope.payerId||!vehicles.has(row.vehicleId)||typeof row.id!=='string'||
      !row.id||seen.has(row.id)||typeof row.amountKopecks!=='string'||
      !/^[1-9][0-9]{0,15}$/.test(row.amountKopecks)||!['refund',paymentKind].includes(row.kind))
      throw Error('invalid_posted_repair_evidence');
    seen.add(row.id);
    const v=totals.get(row.vehicleId)??{count:0,gross:0n,refund:0n};
    v.count++;
    if(row.kind==='refund')v.refund+=BigInt(row.amountKopecks);else v.gross+=BigInt(row.amountKopecks);
    totals.set(row.vehicleId,v);
  }
  return new Map([...totals].map(([id,t])=>[id,{count:t.count,grossKopecks:t.gross.toString(),refundKopecks:t.refund.toString()}]));
}
async function orders(q:Queryable,s:RepairMileageScope){
  // Explicit service allowlist from the existing order model. Diagnostics,
  // callout and customer fee may be included: never label as repair-only.
  return q.query<Posting>(`select l.id::text as id,o.vehicle_id::text as "vehicleId",
    o.client_id::text as "payerId",l.kind,
    to_char(l.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "postedAt",
    (case when l.kind='payment' then -l.amount::bigint else l.amount::bigint end)::text as "amountKopecks"
    from ledger_entries l join orders o on o.id=l.order_id
    join vehicles v on v.id=o.vehicle_id and v.owner_id=o.client_id
    where o.client_id=$1 and o.vehicle_id=any($2::uuid[])
    and o.service in ('electric','diag','air','autonomy','tyre')
    and l.account='client' and ((l.kind='payment' and l.amount<0) or (l.kind='refund' and l.amount>0))
    and l.created_at>=$3::timestamptz and l.created_at<$4::timestamptz
    order by l.created_at,l.id limit 10001`,[s.payerId,s.vehicles.map(v=>v.vehicleId),s.period.from,s.period.to]);
}
async function workshop(q:Queryable,s:RepairMileageScope){
  // All recorded STO receipts and refunds. Some are maintenance, not repair.
  // Reference text, counterparties and provider IDs are never selected.
  return q.query<Posting>(`select e.id::text as id,b.vehicle_id::text as "vehicleId",
    b.client_id::text as "payerId",e.kind,e.amount::bigint::text as "amountKopecks",
    to_char(e.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "postedAt"
    from service_payment_events e join service_bookings b on b.id=e.booking_id
    join vehicles v on v.id=b.vehicle_id and v.owner_id=b.client_id
    where b.client_id=$1 and b.vehicle_id=any($2::uuid[]) and e.kind in ('receipt','refund') and e.amount>0
    and e.created_at>=$3::timestamptz and e.created_at<$4::timestamptz
    order by e.created_at,e.id limit 10001`,[s.payerId,s.vehicles.map(v=>v.vehicleId),s.period.from,s.period.to]);
}
// Only the authorized report calls this source, with an independently
// established historical financial grant. A technical odometer scope is
// NOT a legal financial authorization. No data from HTTP is accepted here.
export const fleetRepairMileagePostedSource:MileageSource=async(q,scope)=>{
  const checked=repairMileageScopeSchema.safeParse(scope);
  if(!checked.success)throw Error('invalid_posted_repair_scope');
  const s=checked.data,ids=s.vehicles.map(v=>v.vehicleId);
  if(ids.length<1||ids.length>100||new Set(ids).size!==ids.length||
    s.period.from>=s.period.to||s.period.to>s.asOf||
    Date.parse(s.period.to)-Date.parse(s.period.from)>366*86400000)throw Error('invalid_posted_repair_scope');
  // Defensive live scope check even inside the authorized snapshot.
  const current=await q.query<{id:string}>(`select id from vehicles where owner_id=$1 and id=any($2::uuid[])`,[s.payerId,ids]);
  if(current.length!==ids.length||new Set(current.map(v=>v.id)).size!==ids.length||
    current.some(v=>!ids.includes(v.id)))throw Error('posted_repair_scope_changed');
  const technical=aggregate(await orders(q,s),s,'payment');
  const sto=aggregate(await workshop(q,s),s,'receipt');
  const vehicles:RepairMileageSnapshot['vehicles']=[];
  for(const v of s.vehicles){
    const d=await readFleetOdometerWindow(q,s.payerId,v.vehicleId,{...s.period,asOf:s.asOf});
    vehicles.push({payerId:s.payerId,vehicleId:v.vehicleId,ownershipEpoch:v.ownershipEpoch,
      ...s.period,distanceCoverage:d.coverage,expenseCoverage:'partial',
      start:d.start,end:d.end,posted:{technicalOrders:technical.get(v.vehicleId)??empty(),workshop:sto.get(v.vehicleId)??empty()}});
  }
  // No posting is promoted to a canonical repair allocation. An empty
  // register is not proof of no costs. Cross-register aliases are unresolved.
  return {vehicles,allocations:[]} satisfies RepairMileageSnapshot;
};
// Explicit staging composition; authority and shared host report budget
// remain mandatory. Not installed by createApp or production configuration.
export function stagedPostedMileageExtension(authority:MileageAuthority,budget:FleetCostMileageExtension['budget']):FleetCostMileageExtension{
  if(typeof authority!=='function'||typeof budget!=='function')throw Error('missing_mileage_dependencies');
  return {authority,budget,source:fleetRepairMileagePostedSource};
}
