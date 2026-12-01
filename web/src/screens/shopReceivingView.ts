// No browser import of server runtime or raw evidence IDs. Recompute the
// projection independently from the public observation stream and order list.
type Obj=Record<string,unknown>;
const obj=(x:unknown):x is Obj=>!!x&&typeof x==='object'&&!Array.isArray(x);
const exact=(x:Obj,keys:string[])=>Object.keys(x).length===keys.length&&keys.every(k=>Object.prototype.hasOwnProperty.call(x,k));
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
const token=(x:unknown):x is string=>typeof x==='string'&&/^[A-Za-z0-9._:-]{1,128}$/.test(x);
const integer=(x:unknown,min:number,max:number):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>=min&&x<=max;
const label=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=120&&x===x.trim()&&!/[\p{C}]/u.test(x);
const nullableLabel=(x:unknown):x is string|null=>x===null||label(x);
const time=(x:unknown):x is string=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(x)&&Number.isFinite(Date.parse(x));
const equal=(a:Obj,b:Obj)=>exact(a,Object.keys(b))&&Object.keys(b).every(k=>a[k]===b[k]);
export type OrderLine={productId:string;name:string;brand:string|null;article:string|null;qty:number};
export function receivingOrderLines(raw:unknown):OrderLine[]|null{
  if(!Array.isArray(raw)||raw.length<1||raw.length>200)return null;
  const rows:OrderLine[]=[];
  for(const x of raw){
    if(!obj(x)||!uuid(x.productId)||!label(x.name)||!nullableLabel(x.brand??null)||
      !nullableLabel(x.article??null)||!integer(x.qty,1,99)||rows.some(y=>y.productId===x.productId))return null;
    rows.push({productId:x.productId,name:x.name,brand:(x.brand??null) as string|null,article:(x.article??null) as string|null,qty:x.qty});
  }
  return rows;
}
type Summary={productId:string;name:string;brand:string|null;article:string|null;ordered:number;observed:number;exactAccepted:number;
  acceptedReturned:number;acceptedNet:number;held:number;rejected:number;heldRemaining:number;rejectedRemaining:number;
  differentIdentity:number;unknownIdentity:number;damaged:number;unknownCondition:number;returned:number;outstanding:number;overage:number;deliveryShortage:number|null};
type Receipt={productId:string|null;brand:string|null;article:string|null;sequence:number;quantity:number;returned:number;identity:'exact'|'different'|'unknown'|'unallocated';
  condition:'intact'|'damaged'|'unknown';decision:'accepted'|'held'|'rejected'};
type EventView={sequence:number;kind:'batch'|'return'|'delivery_closed';observedAt:string;evidenceCount:number;quantity:number|null};
export type ReturnChoice={lineId:string;productId:string|null;brand:string|null;article:string|null;sequence:number;remaining:number};
export type ReceivingView={orderId:string;legalScope:string;authorityRevision:string;version:number;deliveriesClosed:boolean;
  lines:Summary[];unallocated:{observed:number;returned:number;remaining:number};hasOpenDiscrepancy:boolean;events:EventView[];returnChoices:ReturnChoice[]};

export function readReceivingView(raw:unknown,orderId:string,expected:readonly OrderLine[]):ReceivingView|null{
  if(!obj(raw)||!exact(raw,['orderId','legalScope','authorityRevision','version','report','events'])||
    !uuid(orderId)||raw.orderId!==orderId||!token(raw.legalScope)||!token(raw.authorityRevision)||
    !integer(raw.version,0,200)||!Array.isArray(raw.events)||raw.events.length!==raw.version||!obj(raw.report))return null;
  const report=raw.report;
  if(!exact(report,['orderId','eventCount','deliveriesClosed','lines','unallocated','hasOpenDiscrepancy','financialOrStockEffect'])||
    report.orderId!==orderId||report.eventCount!==raw.version||report.financialOrStockEffect!=='none'||
    !Array.isArray(report.lines)||report.lines.length!==expected.length||!obj(report.unallocated))return null;
  const rows:Summary[]=expected.map(x=>({productId:x.productId,name:x.name,brand:x.brand,article:x.article,ordered:x.qty,
    observed:0,exactAccepted:0,acceptedReturned:0,acceptedNet:0,held:0,rejected:0,heldRemaining:0,rejectedRemaining:0,
    differentIdentity:0,unknownIdentity:0,damaged:0,unknownCondition:0,returned:0,outstanding:0,overage:0,deliveryShortage:null}));
  const known=new Map(rows.map(x=>[x.productId,x])),seen=new Set<string>(),receipts=new Map<string,Receipt>(),events:EventView[]=[];
  let closed=false;
  for(const e of raw.events){
    if(!obj(e)||!uuid(e.eventId)||seen.has(e.eventId)||e.orderId!==orderId||!uuid(e.actorId)||e.sequence!==events.length+1||
      !time(e.observedAt)||!integer(e.evidenceCount,0,20))return null;
    const base=['eventId','orderId','sequence','actorId','observedAt','kind','evidenceCount'];
    seen.add(e.eventId);
    let quantity:number|null=null;
    if(e.kind==='batch'){
      if(closed||!exact(e,[...base,'lines'])||!Array.isArray(e.lines)||e.lines.length<1||e.lines.length>200)return null;
      quantity=0;
      for(const x of e.lines){
        if(!obj(x)||!exact(x,['lineId','orderProductId','brand','article','quantity','condition','decision','evidenceCount'])||
          !uuid(x.lineId)||receipts.has(x.lineId)||!(x.orderProductId===null||uuid(x.orderProductId))||
          !nullableLabel(x.brand)||!nullableLabel(x.article)||!integer(x.quantity,1,9999)||!integer(x.evidenceCount,0,20)||
          !(x.condition==='intact'||x.condition==='damaged'||x.condition==='unknown')||
          !(x.decision==='accepted'||x.decision==='held'||x.decision==='rejected'))return null;
        const line=x.orderProductId===null?undefined:known.get(x.orderProductId);
        if(x.orderProductId!==null&&!line)return null;
        const identity=!line?'unallocated':!line.brand||!line.article||!x.brand||!x.article?'unknown':
          line.brand===x.brand&&line.article===x.article?'exact':'different';
        if(x.decision==='accepted'&&(identity!=='exact'||x.condition!=='intact'))return null;
        receipts.set(x.lineId,{productId:x.orderProductId,brand:x.brand,article:x.article,sequence:events.length+1,quantity:x.quantity,returned:0,identity,condition:x.condition,decision:x.decision});
        if(receipts.size>2000)return null;
        quantity+=x.quantity;
      }
    }else if(e.kind==='return'){
      if(!exact(e,[...base,'receiptLineId','quantity'])||!uuid(e.receiptLineId)||!integer(e.quantity,1,9999)||e.evidenceCount===0)return null;
      const r=receipts.get(e.receiptLineId);
      if(!r||r.returned+e.quantity>r.quantity)return null;
      r.returned+=e.quantity;quantity=e.quantity;
    }else if(e.kind==='delivery_closed'){
      if(!exact(e,base)||closed||e.evidenceCount===0)return null;
      closed=true;
    }else return null;
    events.push({sequence:events.length+1,kind:e.kind,observedAt:e.observedAt,evidenceCount:e.evidenceCount,quantity});
  }
  const unallocated={observed:0,returned:0,remaining:0};
  for(const r of receipts.values()){
    const l=r.productId===null?undefined:known.get(r.productId);
    if(!l){unallocated.observed+=r.quantity;unallocated.returned+=r.returned;continue;}
    l.observed+=r.quantity;l.returned+=r.returned;
    if(r.decision==='accepted'){l.exactAccepted+=r.quantity;l.acceptedReturned+=r.returned;}
    else if(r.decision==='held'){l.held+=r.quantity;l.heldRemaining+=r.quantity-r.returned;}
    else {l.rejected+=r.quantity;l.rejectedRemaining+=r.quantity-r.returned;}
    if(r.identity==='different')l.differentIdentity+=r.quantity;
    if(r.identity==='unknown')l.unknownIdentity+=r.quantity;
    if(r.condition==='damaged')l.damaged+=r.quantity;
    if(r.condition==='unknown')l.unknownCondition+=r.quantity;
  }
  unallocated.remaining=unallocated.observed-unallocated.returned;
  for(const l of rows){
    l.acceptedNet=l.exactAccepted-l.acceptedReturned;
    l.outstanding=Math.max(0,l.ordered-l.acceptedNet);l.overage=Math.max(0,l.acceptedNet-l.ordered);
    l.deliveryShortage=closed?l.outstanding:null;
  }
  const discrepancy=unallocated.remaining>0||rows.some(l=>l.overage>0||l.heldRemaining>0||l.rejectedRemaining>0||
    l.differentIdentity>0||l.unknownIdentity>0||l.damaged>0||l.unknownCondition>0||(closed&&l.outstanding>0));
  if(report.deliveriesClosed!==closed||report.hasOpenDiscrepancy!==discrepancy||!equal(report.unallocated,unallocated)||
    report.lines.some((x,i)=>!obj(x)||!equal(x,rows[i])))return null;
  return {orderId,legalScope:raw.legalScope,authorityRevision:raw.authorityRevision,version:raw.version,
    deliveriesClosed:closed,lines:rows,unallocated,hasOpenDiscrepancy:discrepancy,events,
    returnChoices:[...receipts].filter(([,r])=>r.quantity>r.returned).map(([lineId,r])=>({lineId,productId:r.productId,brand:r.brand,article:r.article,sequence:r.sequence,remaining:r.quantity-r.returned}))};
}
