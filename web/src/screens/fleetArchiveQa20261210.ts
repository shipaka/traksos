// #432 QA24H-15: pure presentation helpers, no write or authorization changes.
export type FleetLimits = {perOrder:string;perMonth:string};
export type FleetSettingsDraft = {baseline:any;settings:any;limits:FleetLimits};
const limitText=(v:unknown)=>v==null?'':String(Number(v)/100);
const limitKeys=['perOrder','perMonth'] as const;
export function freshFleetDraft(settings:any):FleetSettingsDraft {
  return {baseline:settings,settings,limits:{perOrder:limitText(settings.perOrder),perMonth:limitText(settings.perMonth)}};
}
export function reconcileFleetDraft(draft:FleetSettingsDraft,next:any) {
  const {baseline,settings,limits}=draft;
  const merged={...next,allow:{...next.allow}};
  const nextLimits={...limits};
  const conflicts:string[]=[];
  if(settings.mode!==baseline.mode){
    merged.mode=settings.mode;
    if(next.mode!==baseline.mode&&next.mode!==settings.mode)conflicts.push('режим подтверждения');
  }
  for(const key of limitKeys){
    if(limits[key]===limitText(baseline[key]))nextLimits[key]=limitText(next[key]);
    else if(next[key]!==baseline[key]&&limits[key]!==limitText(next[key]))conflicts.push(key==='perOrder'?'лимит на заказ':'лимит в месяц');
  }
  for(const key of Object.keys(settings.allow??{})){
    if(settings.allow[key]!==baseline.allow?.[key]){
      merged.allow[key]=settings.allow[key];
      if(next.allow?.[key]!==baseline.allow?.[key]&&next.allow?.[key]!==settings.allow[key])conflicts.push(key);
    }
  }
  return {baseline:next,settings:merged,limits:nextLimits,conflicts};
}
export function fleetDriverLabel(driver:any):string {
  return !driver?'Не назначен':driver.name?.trim()||driver.phone||'Водитель назначен, имя не указано';
}
function firstArchiveInstant(...values:unknown[]):number {
  for(const value of values){if(typeof value!=='string')continue;const n=Date.parse(value);if(Number.isFinite(n))return n;}
  return -Infinity;
}
const orderOutcome=(x:any)=>firstArchiveInstant(x.status==='cancelled'?x.cancelled_at:x.status==='completed'?x.completed_at:null,x.created_at);
const bookingOutcome=(x:any)=>firstArchiveInstant(x.status==='closed'?x.closedAt:null,x.lastChangedAt,x.createdAt);
function newestCase(x:{orders:any[];bookings:any[]}){
 return Math.max(...x.orders.map(orderOutcome),...x.bookings.map(bookingOutcome));
}
export function groupClosedCases(orders:any[],bookings:any[]){
  const byId=new Map(orders.map(o=>[o.id,o]));
  const root=(o:any):string=>{
    if(o.case_root_id)return o.case_root_id;
    const visited=new Set<string>();
    let current=o;
    while(current&&!visited.has(current.id)){
      visited.add(current.id);
      if(current.case_root_id)return current.case_root_id;
      const parent=current.continuation_of??current.consult_of;
      if(!parent)return current.id;
      if(!byId.has(parent))return parent;
      current=byId.get(parent);
    }
    return o.id;
  };
  const groups=new Map<string,{orders:any[];bookings:any[]}>();
  for(const o of [...orders].sort((a,b)=>+new Date(a.created_at)-+new Date(b.created_at))){
    const k=root(o);
    if(!groups.has(k))groups.set(k,{orders:[],bookings:[]});
    groups.get(k)!.orders.push(o);
  }
  const loose:any[]=[];
  const seen=new Set<string>();
  for(const b of bookings){
    if(seen.has(b.id))continue;
    seen.add(b.id);
    const order=byId.get(b.fromOrderId);
    // Only attach to a group derived from orders visible to this account.
    const group=(b.caseRootId?groups.get(b.caseRootId):undefined)??(order?groups.get(root(order)):groups.get(b.fromOrderId));
    if(group)group.bookings.push(b);else loose.push(b);
  }
  return {list:[...groups.values()].sort((a,b)=>newestCase(b)-newestCase(a)),loose:loose.sort((a,b)=>bookingOutcome(b)-bookingOutcome(a))};
}

// Chronology uses the recorded service date (scheduled day for a booking,
// creation day for a dispatch). Missing/invalid dates remain explicit and last.
export function closedCaseTimeline(group:{orders:any[];bookings:any[]}){
  const day=(value:unknown)=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(value)&&Number.isFinite(Date.parse(value))?value.slice(0,10):'';
  return [...group.orders.map(row=>({kind:'order' as const,row,day:day(row.created_at)})),
    ...group.bookings.map(row=>({kind:'booking' as const,row,day:day(row.whenDay)}))]
    .sort((a,b)=>(a.day||'9999-99-99').localeCompare(b.day||'9999-99-99'));
}
