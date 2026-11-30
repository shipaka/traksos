// Read-only planning; no allocation, reservation, price or purchasing.
export type PartDemandLine={lineId:string;defectId:string;assembly:string;partNumber:string|null;quantity:number;compatibility:'unverified'|'verified'};
export type CatalogMatch={lineId:string;skuId:string;unit:'piece';verified:true};
export type InventoryBalance={skuId:string;onHand:number;reserved:number;unit:'piece'};
export type InventorySnapshot={kind:'unavailable'}|{kind:'available';balances:readonly InventoryBalance[];observedAtMs:number};
type Unmatched={lineId:string;defectId:string;quantity:number;reason:'compatibility_unverified'|'part_number_missing'|'catalog_match_missing'};
const int=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const present=(v:string)=>typeof v==='string'&&v.trim().length>0;
const fail=()=>{throw new Error('invalid_parts_demand_snapshot');};
export function planFleetPartsDemand(lines:readonly PartDemandLine[],matches:readonly CatalogMatch[],inventory:InventorySnapshot,now:number){
  if(!int(now)||lines.length>100||matches.length>100||!['available','unavailable'].includes(inventory.kind))fail();
  const byLine=new Map<string,PartDemandLine>();
  for(const l of lines){
    if(!present(l.lineId)||!present(l.defectId)||!present(l.assembly)||!int(l.quantity)||l.quantity<1||l.quantity>1000||
      !['unverified','verified'].includes(l.compatibility)||byLine.has(l.lineId))fail();
    byLine.set(l.lineId,l);
  }
  const mapped=new Map<string,string>();
  for(const m of matches){
    const l=byLine.get(m.lineId);
    if(!l||l.compatibility!=='verified'||!l.partNumber||!present(m.skuId)||m.verified!==true||m.unit!=='piece'||mapped.has(m.lineId))fail();
    mapped.set(m.lineId,m.skuId);
  }
  const totals=new Map<string,{required:number;lineIds:string[]}>();
  const unmatched:Unmatched[]=[];
  for(const l of lines){
    const sku=mapped.get(l.lineId);
    if(!sku){
      unmatched.push({lineId:l.lineId,defectId:l.defectId,quantity:l.quantity,
        reason:!l.partNumber?'part_number_missing':l.compatibility!=='verified'?'compatibility_unverified':'catalog_match_missing'});
      continue;
    }
    const group=totals.get(sku)??{required:0,lineIds:[]};
    group.required+=l.quantity;group.lineIds.push(l.lineId);totals.set(sku,group);
  }
  const balances=new Map<string,InventoryBalance>();
  if(inventory.kind==='available'){
    if(!int(inventory.observedAtMs)||inventory.observedAtMs>now||inventory.balances.length>100)fail();
    for(const b of inventory.balances){
      if(!totals.has(b.skuId)||balances.has(b.skuId)||b.unit!=='piece'||
        !int(b.onHand)||!int(b.reserved)||b.reserved>b.onHand)fail();
      balances.set(b.skuId,b);
    }
  }
  const items=[...totals].sort(([a],[b])=>a.localeCompare(b)).map(([skuId,g])=>{
    const b=balances.get(skuId),available=b?b.onHand-b.reserved:null;
    return {skuId,...g,onHand:b?.onHand??null,reserved:b?.reserved??null,available,
      shortfall:available===null?null:Math.max(0,g.required-available),
      status:available===null?'inventory_unknown' as const:available<g.required?'shortfall' as const:'covered' as const};
  });
  return {items,unmatched,inventoryObservedAtMs:inventory.kind==='available'?inventory.observedAtMs:null,
    complete:unmatched.length===0&&items.every(i=>i.status!=='inventory_unknown'),
    reservationCreated:false as const,purchaseCreated:false as const};
}
