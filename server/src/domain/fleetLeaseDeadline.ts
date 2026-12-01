// Candidate projection only: use a complete, already authorized canonical P12-06 snapshot.
// Never use this as an authorization check or as a contract lifecycle writer.
export type LeaseRevision = {
  organizationId:string; authorityEpoch:string; contractId:string; vehicleId:string;
  kind:'rental'|'leasing'; revision:number;
  state:'confirmed'|'unconfirmed'|'ended'; endOn:string|null;
};
export type LeaseDeadlineInput = {
  organizationId:string; authorityEpoch:string; coverage:'complete'|'partial';
  from:string; to:string; asOf:string; revisions:readonly LeaseRevision[];
};
export type LeaseDeadline = {
  contractId:string; vehicleId:string; kind:LeaseRevision['kind']; revision:number;
  day:string; status:'upcoming'|'due_today'|'overdue';
};
export type LeaseDeadlineReport =
  | {status:'unavailable'; items:[]; unknown:null}
  | {status:'complete'; items:LeaseDeadline[]; unknown:number};
const hidden=():LeaseDeadlineReport=>({status:'unavailable',items:[],unknown:null});
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(v);
function day(v:unknown):v is string {
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||v.startsWith('0000'))return false;
  const ms=Date.parse(v+'T00:00:00.000Z');
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===v;
}
const MAX_ROWS=5000,MAX_DAYS=366;
export function projectFleetLeaseDeadlines(input:LeaseDeadlineInput):LeaseDeadlineReport {
  if(!input||!id(input.organizationId)||!id(input.authorityEpoch)||input.coverage!=='complete'||
    !day(input.from)||!day(input.to)||!day(input.asOf)||input.from>input.to||
    Date.parse(input.to)-Date.parse(input.from)>MAX_DAYS*86400000||
    !Array.isArray(input.revisions)||input.revisions.length>MAX_ROWS)return hidden();
  const latest=new Map<string,LeaseRevision>();
  const seen=new Set<string>();
  for(const row of input.revisions){
    if(!row||row.organizationId!==input.organizationId||row.authorityEpoch!==input.authorityEpoch||
      !id(row.contractId)||!id(row.vehicleId)||!['rental','leasing'].includes(row.kind)||
      !Number.isSafeInteger(row.revision)||row.revision<1||
      !['confirmed','unconfirmed','ended'].includes(row.state)||
      !(row.endOn===null||day(row.endOn)))return hidden();
    const key=row.contractId+':'+row.revision;
    // The provider must supply distinct revisions, not a joined/duplicated result.
    if(seen.has(key))return hidden();
    seen.add(key);
    const previous=latest.get(row.contractId);
    if(previous&&(previous.vehicleId!==row.vehicleId||previous.kind!==row.kind))return hidden();
    if(!previous||row.revision>previous.revision)latest.set(row.contractId,row);
  }
  const items:LeaseDeadline[]=[];
  let unknown=0;
  // Select newest revision BEFORE applying calendar dates; never resurrect a superseded date.
  for(const row of latest.values()){
    if(row.state==='ended')continue;
    if(row.state!=='confirmed'||row.endOn===null){unknown++;continue;}
    if(row.endOn<input.from||row.endOn>input.to)continue;
    items.push({contractId:row.contractId,vehicleId:row.vehicleId,kind:row.kind,
      revision:row.revision,day:row.endOn,status:row.endOn<input.asOf?'overdue':
      row.endOn===input.asOf?'due_today':'upcoming'});
  }
  items.sort((a,b)=>a.day<b.day?-1:a.day>b.day?1:a.contractId<b.contractId?-1:a.contractId>b.contractId?1:0);
  return {status:'complete',items,unknown};
}
