// Conservative exact-window projection of human-reviewed odometer evidence.
// Not a financial grant, not proof of actual travel independent of review.
export type OdometerPoint={id:string;observedAt:string;status:'pending'|'confirmed'|'rejected';
  reviewedAt:string|null;km:number|null;continuity:'baseline'|'continuous'|'reset'|null;
  previousId:string|null;segmentId:string|null};
export type OdometerWindow={from:string;to:string;asOf:string};
type Boundary={at:string;km:number;continuityId:string;confirmedAt:string};
type Result={coverage:'complete'|'partial'|'unavailable';start:Boundary|null;end:Boundary|null};
const empty=(coverage:Result['coverage']):Result=>({coverage,start:null,end:null});
const instant=(v:string)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&new Date(Date.parse(v)).toISOString()===v;
export function projectOdometerWindow(w:OdometerWindow,points:readonly OdometerPoint[]):Result{
  if(!instant(w.from)||!instant(w.to)||!instant(w.asOf)||w.from>=w.to||w.to>w.asOf||
     points.length>10000)throw Error('invalid_odometer_window');
  const seen=new Set<string>();
  for(const p of points){
    if(typeof p.id!=='string'||!p.id||seen.has(p.id)||!instant(p.observedAt)||
      p.observedAt<w.from||p.observedAt>w.to||
      !['pending','confirmed','rejected'].includes(p.status))throw Error('invalid_odometer_point');
    seen.add(p.id);
    if(p.reviewedAt!==null&&(!instant(p.reviewedAt)||p.reviewedAt<p.observedAt||p.reviewedAt>w.asOf))
      throw Error('invalid_odometer_review');
    if(p.status==='pending'&&p.reviewedAt!==null)throw Error('invalid_odometer_review');
    if(p.status!=='pending'&&p.reviewedAt===null)throw Error('invalid_odometer_review');
    if(p.status==='confirmed'&&(!Number.isSafeInteger(p.km)||p.km===null||p.km<0||
       !p.segmentId||!p.continuity||!['baseline','continuous','reset'].includes(p.continuity)))
      throw Error('invalid_odometer_confirmation');
  }
  if(!points.length)return empty('unavailable');
  if(points.some(p=>p.status==='pending'))return empty('partial');
  const verified=points.filter(p=>p.status==='confirmed').sort((a,b)=>a.observedAt.localeCompare(b.observedAt));
  if(!verified.length)return empty('unavailable');
  const first=verified[0],last=verified[verified.length-1];
  if(first.observedAt!==w.from||last.observedAt!==w.to||verified.length<2)return empty('partial');
  for(let i=1;i<verified.length;i++){
    const a=verified[i-1],b=verified[i];
    if(a.observedAt>=b.observedAt||b.previousId!==a.id||b.continuity!=='continuous'||
       a.segmentId!==b.segmentId||b.km!<a.km!)return empty('partial');
  }
  const boundary=(p:OdometerPoint):Boundary=>({at:p.observedAt,km:p.km!,
    continuityId:p.segmentId!,confirmedAt:p.reviewedAt!});
  return {coverage:'complete',start:boundary(first),end:boundary(last)};
}
// Integer km input or integer miles, converted once with exact half-up rounding.
export function odometerKm(value:number,unit:'km'|'mi'){
  if(!Number.isSafeInteger(value)||value<0||value>100000000||!['km','mi'].includes(unit))
    throw Error('invalid_odometer_value');
  return unit==='km'?value:Number((BigInt(value)*1609344n+500000n)/1000000n);
}
